import type { DecisionRecord, Reason } from '../ai/types';
import { clamp01 } from '../core/math';
import type { Content } from '../content/types';
import type { GameState, Nation, NationId, War } from '../state/types';
import { yearsPerTick } from './economy';
import { humanRuledNation } from './humanRuled';
import { endRule } from './leaders';
import { ticksPerYear } from './parliament';
import { enemyOf, refreshRelations, relationOf, transferProvince, warScore } from './war';

/**
 * PLACEHOLDER full annexation (data/balance.json "annex", docs/annexation.md). A winner with a war
 * score of `winScore` and the loser's capital in its hands may annex the whole nation as peace
 * terms; a puppet can be absorbed any time. Either costs political capital. The annexed nation
 * stays in `state.nations` as `defunct` (no provinces, no part in the world) so that news,
 * history and saved references still resolve.
 */

/** What a winning side asks for when a war ends. */
export type PeaceTerms = 'provinces' | 'puppet' | 'annex';

export type AnnexResult = { ok: true } | { ok: false; reason: string };

function without<T>(record: Record<string, T>, id: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => key !== id));
}

/** Nations that still exist (annexed ones stay in `state.nations` but are skipped). */
export function liveNations(state: Pick<GameState, 'nations'>): Nation[] {
  return state.nations.filter((n) => !n.defunct);
}

/** Political capital the annexer pays: grows with the target's population, cheaper for kin. */
export function annexCost(winner: Nation, target: Nation, content: Content): number {
  const a = content.balance.annex;
  const raw = a.costBase + a.costPerMillion * target.population;
  const factor = winner.culture === target.culture ? a.sameCultureCost : 1;
  return Math.round(Math.min(a.costMax, raw * factor) * 10) / 10;
}

/** Why `winner` cannot annex the loser of `war` yet, or null when it can (cost aside). */
export function cannotAnnexByWar(
  state: GameState,
  war: War,
  winnerId: NationId,
  content: Content,
): string | null {
  const loserId = enemyOf(war, winnerId);
  const loser = state.nations.find((n) => n.id === loserId);
  if (!loser || loser.defunct) return 'nothing left to annex';
  if (warScore(state, war, winnerId) < content.balance.annex.winScore) {
    return `needs a war score of ${content.balance.annex.winScore}`;
  }
  if (state.provinceState[loser.capital]?.occupier !== winnerId) {
    return "the loser's capital must be occupied";
  }
  return null;
}

/** Why `nation` cannot annex its puppet `target`, or null. */
export function cannotAnnexPuppet(
  state: GameState,
  nation: Nation,
  target: Nation | undefined,
  content: Content,
): string | null {
  if (!target || target.defunct || target.overlord !== nation.id) return 'not your puppet';
  const cost = annexCost(nation, target, content);
  if (nation.resources.politicalCapital < cost) return `needs ${cost} political capital`;
  void state;
  return null;
}

/** Absorb a puppet into its overlord. */
export function annexPuppet(
  state: GameState,
  nation: Nation,
  targetId: NationId,
  content: Content,
): AnnexResult {
  const target = state.nations.find((n) => n.id === targetId);
  const why = cannotAnnexPuppet(state, nation, target, content);
  if (why || !target) return { ok: false, reason: why ?? 'not your puppet' };
  nation.resources.politicalCapital -= annexCost(nation, target, content);
  annexNation(state, nation, target, content);
  return { ok: true };
}

/**
 * The winner takes the whole loser: provinces, people and half its money and goods. Treaties,
 * deals and agents tied to it end; its other wars end; the world reacts; the annexer starts a
 * long integration with rebels in the new provinces.
 */
export function annexNation(
  state: GameState,
  winner: Nation,
  loser: Nation,
  content: Content,
): void {
  const a = content.balance.annex;
  const rel = relationOf(state, winner.id, loser.id);
  const opinion = rel?.opinion ?? 0.5;
  const loserPopulation = loser.population;
  const strict = winner.occupationPolicy === 'strict' ? a.rebelsStrict : 0;

  // Provinces, with rebels and unrest from the first day.
  for (const id of [...loser.provinces]) {
    const kin = state.map.provinces[id]?.culture === winner.culture;
    transferProvince(state, id, loser, winner);
    const ps = state.provinceState[id];
    if (!ps) continue;
    const base = a.rebelsBase * (kin ? a.rebelsSameCulture : 1);
    ps.rebels = Math.min(
      a.rebelsMax,
      base * (1 + strict + a.rebelsOpinion * (1 - clamp01(opinion))),
    );
    ps.rebelYears = 0;
    ps.unrest = clamp01(ps.unrest + (kin ? 0 : a.unrestBump));
  }
  winner.resources.treasury += loser.resources.treasury * a.treasuryShare;
  for (const key of Object.keys(loser.stockpile) as (keyof Nation['stockpile'])[]) {
    winner.stockpile[key] += loser.stockpile[key] * a.stockpileShare;
    loser.stockpile[key] = 0;
  }
  winner.integrating.push({
    from: loser.id,
    until: state.tick + a.integrationYears * ticksPerYear(state),
    population: loserPopulation,
  });

  // The loser stops existing.
  const humanFell =
    humanRuledNation(loser) || state.oppositions.some((o) => o.nationId === loser.id);
  loser.defunct = { tick: state.tick, by: winner.id };
  loser.population = 0;
  loser.provinces = [];
  loser.resources.treasury = 0;
  loser.resources.manpower = 0;
  loser.resources.industry = { civilian: 0, military: 0 };
  for (const u of Object.keys(loser.forces)) loser.forces[u as keyof Nation['forces']] = 0;
  loser.air = 0;
  loser.navy = 0;
  loser.generals = [];
  loser.construction = [];
  loser.overlord = null;
  loser.sanctions = [];
  loser.debt.principal = 0;
  loser.nuclear.warheads = 0;
  loser.nuclear.programme = false;
  loser.events.pending = [];
  loser.events.scheduled = [];
  loser.diplomacy.offers = [];
  loser.diplomacy.pactOffers = [];
  loser.intel.network = {};
  loser.intel.fresh = {};
  loser.intel.error = {};
  loser.intel.focus = null;
  if (humanFell) endRule(state, loser, 'conquered');

  // Everything that named the loser.
  state.wars = state.wars.filter((w) => w.attacker !== loser.id && w.defender !== loser.id);
  state.relations = state.relations.filter((r) => r.a !== loser.id && r.b !== loser.id);
  state.loans = state.loans.filter((l) => l.lender !== loser.id && l.borrower !== loser.id);
  state.contracts = state.contracts.filter((c) => c.seller !== loser.id && c.buyer !== loser.id);
  for (const bloc of state.blocs) bloc.members = bloc.members.filter((m) => m !== loser.id);
  state.blocs = state.blocs.filter((b) => b.members.length >= 2);
  for (const ps of state.provinceState) if (ps.occupier === loser.id) ps.occupier = null;
  for (const n of state.nations) {
    if (n.overlord === loser.id) n.overlord = null;
    n.sanctions = n.sanctions.filter((id) => id !== loser.id);
    n.diplomacy.offers = n.diplomacy.offers.filter((o) => o.from !== loser.id);
    n.diplomacy.pactOffers = n.diplomacy.pactOffers.filter((o) => o.from !== loser.id);
    n.intel.network = without(n.intel.network, loser.id);
    n.intel.fresh = without(n.intel.fresh, loser.id);
    n.intel.error = without(n.intel.error, loser.id);
    if (n.intel.focus === loser.id) n.intel.focus = null;
  }
  refreshRelations(state, content);

  // The world reacts: every nation that has dealings with the annexer likes it less.
  const worldPopulation = liveNations(state).reduce((s, n) => s + n.population, 0);
  const size = worldPopulation > 0 ? winner.population / worldPopulation : 0;
  for (const other of liveNations(state)) {
    if (other.id === winner.id) continue;
    const r = relationOf(state, winner.id, other.id);
    if (!r) continue;
    const kin = other.culture === loser.culture || winner.culture === loser.culture;
    const scale = kin ? a.sameCultureReaction : 1;
    const neighbour = r.border > 0;
    r.opinion = clamp01(
      r.opinion -
        scale *
          (a.opinionDrop + (neighbour ? a.neighbourOpinionDrop : 0) + a.sizeOpinionDrop * size),
    );
    r.tension = clamp01(r.tension + scale * (neighbour ? a.neighbourTensionRise : a.tensionRise));
    if (other.culture === loser.culture) {
      if (r.a === winner.id) r.grudge.b = clamp01(r.grudge.b + a.grudge);
      else r.grudge.a = clamp01(r.grudge.a + a.grudge);
    }
  }
}

/** The integration bill: political capital and stability while annexed people are absorbed. */
export function updateIntegration(state: GameState, nation: Nation, content: Content): void {
  if (nation.integrating.length === 0) return;
  const a = content.balance.annex;
  const dt = yearsPerTick(state);
  nation.integrating = nation.integrating.filter((x) => x.until > state.tick);
  for (const x of nation.integrating) {
    nation.resources.politicalCapital = Math.max(
      0,
      nation.resources.politicalCapital - a.integrationCapitalPerMillion * x.population * dt,
    );
    const share = nation.population > 0 ? Math.min(1, x.population / nation.population) : 0;
    nation.resources.stability = clamp01(
      nation.resources.stability - a.integrationStability * share * dt,
    );
  }
}

/** Terms the AI winner takes, with the reasons. Pays the cost when it chooses to annex. */
export function aiPeaceTerms(
  state: GameState,
  war: War,
  winner: Nation,
  loser: Nation,
  content: Content,
): { terms: PeaceTerms; record: DecisionRecord } {
  const a = content.balance.annex;
  const attScore = warScore(state, war, winner.id);
  const options: { choice: PeaceTerms; reasons: Reason[] }[] = [
    {
      choice: 'provinces',
      reasons: [{ factor: 'take the occupied land', contribution: a.ai.provincesBase }],
    },
  ];
  if (attScore >= content.balance.pacts.puppetWinScore && !loser.overlord && !winner.overlord) {
    options.push({
      choice: 'puppet',
      reasons: [{ factor: 'a client state is cheap', contribution: a.ai.puppetBase }],
    });
  }
  const cost = annexCost(winner, loser, content);
  const eligible =
    cannotAnnexByWar(state, war, winner.id, content) === null &&
    winner.resources.politicalCapital >= cost &&
    !winner.overlord;
  if (eligible) {
    const worldPopulation = liveNations(state).reduce((s, n) => s + n.population, 0);
    const kin = winner.culture === loser.culture;
    options.push({
      choice: 'annex',
      reasons: [
        { factor: 'annexing is a big step', contribution: a.ai.base },
        { factor: 'aggressive leader', contribution: a.ai.aggressive * winner.traits.aggressive },
        ...(winner.ideology === 'nationalist'
          ? [{ factor: 'nationalist ideology', contribution: a.ai.nationalist }]
          : []),
        ...(kin ? [{ factor: 'same culture: unification', contribution: a.ai.sameCulture }] : []),
        {
          factor: 'size of the loser against our own',
          contribution:
            -a.ai.loserSize * Math.min(1, loser.population / Math.max(0.1, winner.population)),
        },
        {
          factor: 'we are already big',
          contribution:
            -a.ai.worldShare * (worldPopulation > 0 ? winner.population / worldPopulation : 0),
        },
      ],
    });
  }
  const scored = options
    .map((o) => ({ ...o, score: o.reasons.reduce((s, r) => s + r.contribution, 0) }))
    .sort((x, y) => y.score - x.score);
  const best = scored[0] as (typeof scored)[number];
  const round = (n: number): number => Math.round(n * 1000) / 1000 + 0;
  return {
    terms: best.choice,
    record: {
      tick: state.tick,
      date: state.date,
      nationId: winner.id,
      kind: 'war',
      choice: `peace terms: ${best.choice} ${loser.name}`,
      score: round(best.score),
      reasons: [...best.reasons]
        .sort((x, y) => Math.abs(y.contribution) - Math.abs(x.contribution))
        .slice(0, 3)
        .map((r) => ({ factor: r.factor, contribution: round(r.contribution) })),
      options: scored.map((o) => ({ choice: o.choice, score: round(o.score) })),
    },
  };
}
