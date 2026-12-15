import { affinity } from './ideology';
import { liveNations } from './annex';
import { regimeOpinion } from './regime';
import { approach, clamp01 } from '../core/math';
import type { Content, FactionId, TreatyDef, TreatyKind } from '../content/types';
import type { Bloc, GameState, Nation, NationId, Relation, War } from '../state/types';
import type { Reason } from '../ai/types';
import { yearsPerTick } from './economy';
import { believedArmy } from './intel';
import { enemyOf, relationOf, startWar, warBetween, warsOf } from './war';

export const TREATY_KINDS: readonly TreatyKind[] = [
  'nonAggression',
  'guarantee',
  'defensive',
  'alliance',
];

export function treatyDef(content: Content, kind: TreatyKind): TreatyDef {
  const t = content.treaties.kinds.find((k) => k.id === kind);
  if (!t) throw new Error(`Unknown treaty kind ${kind}`);
  return t;
}

function nationOf(state: GameState, id: NationId): Nation {
  const n = state.nations.find((x) => x.id === id);
  if (!n) throw new Error(`Unknown nation ${id}`);
  return n;
}

/** Rivalry with a third nation that both share, weighted by how strong it is (0..1). */
export function sharedThreat(state: GameState, a: NationId, b: NationId, content: Content): number {
  // The proposer's picture of the world: other nations' armies come through its intelligence.
  const strengths = liveNations(state).map((n) => believedArmy(state, a, n, content));
  const mean = strengths.reduce((x, y) => x + y, 0) / Math.max(1, strengths.length);
  let best = 0;
  liveNations(state).forEach((c, i) => {
    if (c.id === a || c.id === b) return;
    const ra = relationOf(state, a, c.id);
    const rb = relationOf(state, b, c.id);
    if (!ra || !rb) return;
    const share = Math.min(1, (strengths[i] ?? 0) / Math.max(1e-9, 2 * mean));
    best = Math.max(best, Math.min(ra.tension, rb.tension) * share);
  });
  return best;
}

/** True when both nations are at war with some third nation. */
export function haveCommonEnemy(state: GameState, a: NationId, b: NationId): boolean {
  const enemiesA = new Set(warsOf(state, a).map((w) => enemyOf(w, a)));
  return warsOf(state, b).some((w) => {
    const e = enemyOf(w, b);
    return e !== a && enemiesA.has(e);
  });
}

/** Treaties that bind `id` to fight: alliances, defensive pacts and guarantees it has given. */
export function commitments(state: GameState, id: NationId): number {
  let n = 0;
  for (const r of state.relations) {
    if (r.a !== id && r.b !== id) continue;
    if (!r.treaty) continue;
    const kind = r.treaty.kind;
    if (
      kind === 'alliance' ||
      kind === 'defensive' ||
      (kind === 'guarantee' && r.treaty.by === id)
    ) {
      n += 1;
    }
  }
  return n;
}

export interface TreatyEvaluation {
  /** Why the treaty cannot be signed at all, or null. */
  blocked: string | null;
  reasons: Reason[];
  score: number;
  /** The target would accept (not blocked and the score reaches the treaty's threshold). */
  accepts: boolean;
}

/** How `target` judges a treaty offered by `proposer`. Pure. */
export function evaluateTreaty(
  state: GameState,
  proposer: NationId,
  target: NationId,
  kind: TreatyKind,
  content: Content,
): TreatyEvaluation {
  const d = content.balance.diplomacy;
  const def = treatyDef(content, kind);
  const rel = relationOf(state, proposer, target);
  const none = (blocked: string): TreatyEvaluation => ({
    blocked,
    reasons: [],
    score: -1,
    accepts: false,
  });
  if (proposer === target) return none('same nation');
  if (!rel) return none('no relation');
  if (warBetween(state, proposer, target)) return none('at war');
  if (rel.embargo !== null) return none('embargo in force');
  const existing = rel.treaty ? treatyDef(content, rel.treaty.kind) : null;
  if (existing && existing.rank >= def.rank) return none('an equal or stronger treaty is in force');
  const max = d.maxCommitments;
  const upgrade = rel.treaty !== null && treatyDef(content, rel.treaty.kind).rank >= 2;
  if (def.rank >= 2 && !upgrade) {
    if (commitments(state, proposer) >= max && kind !== 'nonAggression') {
      return none('too many commitments');
    }
    if (kind !== 'guarantee' && commitments(state, target) >= max) {
      return none('they have too many commitments');
    }
  }
  const betrayal = nationOf(state, proposer).diplomacy.betrayal;
  const reasons: Reason[] = [
    { factor: 'opinion', contribution: d.opinionWeight * (rel.opinion - 0.5) },
    { factor: 'trust', contribution: d.trustWeight * (rel.trust - betrayal - 0.5) },
    {
      factor: kind === 'nonAggression' ? 'wants calm' : 'shared threat',
      contribution:
        kind === 'nonAggression'
          ? 0.3 * rel.tension
          : d.threatWeight * sharedThreat(state, proposer, target, content),
    },
    {
      factor: 'ideology',
      contribution:
        content.balance.ideology.dealPerAffinity *
        affinity(content, nationOf(state, proposer).ideology, nationOf(state, target).ideology),
    },
    {
      factor: 'common enemy',
      contribution: haveCommonEnemy(state, proposer, target) ? d.commonEnemyBonus : 0,
    },
  ];
  const score = reasons.reduce((a, r) => a + r.contribution, 0);
  const blocked = rel.opinion < def.minOpinion ? 'opinion too low' : null;
  return { blocked, reasons, score, accepts: blocked === null && score >= def.acceptScore };
}

/** Domestic ratification: a democracy's parliament votes by faction stance; others pass it. */
export function ratifies(
  nation: Nation,
  kind: TreatyKind,
  content: Content,
): { passes: boolean; yes: number; no: number } {
  const def = treatyDef(content, kind);
  let yes = 0;
  let no = 0;
  for (const f of nation.factions) {
    const stance = def.stance[f.id] ?? 0;
    const seats = nation.parliament.seats[f.id] ?? 0;
    if (stance > 0.15) yes += seats;
    else if (stance < -0.15) no += seats;
  }
  const vote = content.governments[nation.government].parliament === 'vote';
  return { passes: !vote || yes >= no + content.balance.diplomacy.ratifyMinYes, yes, no };
}

function shiftApprovals(nation: Nation, kind: TreatyKind, other: Nation, content: Content): void {
  const def = treatyDef(content, kind);
  for (const f of nation.factions) {
    f.approval = clamp01(f.approval + 0.05 * (def.stance[f.id as FactionId] ?? 0));
  }
  if (
    def.rank >= 3 &&
    (nation.government !== other.government ||
      affinity(content, nation.ideology, other.ideology) < 0)
  ) {
    const f = nation.factions.find((x) => x.id === 'ideological');
    if (f) f.approval = clamp01(f.approval - content.balance.diplomacy.ideologyApprovalHit);
  }
}

/** Put a treaty into force between two nations (the caller has checked and charged everything). */
export function signTreaty(
  state: GameState,
  proposer: Nation,
  target: Nation,
  kind: TreatyKind,
  content: Content,
): void {
  const rel = relationOf(state, proposer.id, target.id);
  if (!rel) return;
  rel.treaty = { kind, since: state.tick, by: proposer.id };
  rel.opinion = clamp01(rel.opinion + 0.05);
  shiftApprovals(proposer, kind, target, content);
  shiftApprovals(target, kind, proposer, content);
}

/** End a treaty. The breaker is seen to have broken its word by everyone. */
export function breakTreaty(
  breaker: Nation,
  rel: Relation,
  content: Content,
  byWar: boolean,
): void {
  if (!rel.treaty) return;
  const d = content.balance.diplomacy;
  rel.treaty = null;
  rel.trust = 0;
  rel.opinion = clamp01(rel.opinion - d.breakOpinion);
  breaker.diplomacy.betrayal = Math.min(
    1,
    breaker.diplomacy.betrayal + (byWar ? d.warBreakBetrayal : d.breakBetrayal),
  );
}

// --- Calls to arms -------------------------------------------------------------------------

export interface JoinOption {
  war: War;
  /** The treaty partner being helped. */
  partner: NationId;
  /** The enemy to declare war on. */
  enemy: NationId;
  kind: TreatyKind;
}

/** Wars a nation's treaty partners are fighting that it is bound (and able) to join. */
export function joinOptions(state: GameState, nation: Nation, content: Content): JoinOption[] {
  const out: JoinOption[] = [];
  for (const war of state.wars) {
    for (const partnerId of [war.attacker, war.defender]) {
      if (partnerId === nation.id) continue;
      const rel = relationOf(state, nation.id, partnerId);
      const treaty = rel?.treaty;
      if (!rel || !treaty) continue;
      const defending = partnerId === war.defender;
      const bound =
        treaty.kind === 'alliance' ||
        (treaty.kind === 'defensive' && defending) ||
        (treaty.kind === 'guarantee' && defending && treaty.by === nation.id);
      if (!bound) continue;
      const enemy = enemyOf(war, partnerId);
      if (enemy === nation.id) continue;
      if (cannotJoin(state, nation, enemy, content) !== null) continue;
      out.push({ war, partner: partnerId, enemy, kind: treaty.kind });
    }
  }
  return out;
}

/** Why `nation` cannot declare war on `enemy` to help a partner, or null. */
export function cannotJoin(
  state: GameState,
  nation: Nation,
  enemy: NationId,
  content: Content,
): string | null {
  const rel = relationOf(state, nation.id, enemy);
  if (!rel || (rel.border <= 0 && rel.seaLinks <= 0))
    return 'no land or strait border to the enemy';
  if (warBetween(state, nation.id, enemy)) return 'already at war with the enemy';
  if (state.tick < rel.truceUntil) return 'truce in force';
  if (rel.treaty) return 'a treaty with the enemy is in force';
  if (nation.resources.politicalCapital < content.balance.diplomacy.joinCost) {
    return `needs ${content.balance.diplomacy.joinCost} political capital`;
  }
  return null;
}

export function joinWar(state: GameState, nation: Nation, enemy: Nation, content: Content): War {
  nation.resources.politicalCapital -= content.balance.diplomacy.joinCost;
  const war = startWar(state, nation, enemy, content, 'ally');
  return war;
}

// --- Per tick ------------------------------------------------------------------------------

function inSameBloc(state: GameState, a: NationId, b: NationId): boolean {
  return state.blocs.some((bl) => bl.members.includes(a) && bl.members.includes(b));
}

/** Opinion and trust drift, treaty effects, offer expiry and bloc formation. */
export function updateDiplomacy(state: GameState, content: Content): void {
  const d = content.balance.diplomacy;
  const dt = yearsPerTick(state);
  const byId = new Map(liveNations(state).map((n) => [n.id, n]));
  for (const rel of state.relations) {
    const a = byId.get(rel.a) as Nation;
    const b = byId.get(rel.b) as Nation;
    const target = clamp01(
      d.opinionBase +
        d.opinionPerTension * rel.tension +
        (rel.deal ? d.opinionPerDeal : 0) +
        (a.culture === b.culture ? d.opinionPerKin : 0) +
        content.balance.ideology.opinionPerAffinity * affinity(content, a.ideology, b.ideology) +
        regimeOpinion(a, b, content) +
        (rel.treaty ? d.opinionPerTreaty : 0) +
        (rel.embargo !== null ? d.opinionPerEmbargo : 0) +
        (d.opinionPerGrudge * (rel.grudge.a + rel.grudge.b)) / 2 +
        (inSameBloc(state, rel.a, rel.b) ? d.opinionPerBloc : 0),
    );
    rel.opinion = approach(rel.opinion, target, d.opinionRate * dt);
    if (rel.treaty) {
      rel.trust = clamp01(rel.trust + d.trustPerYearTreaty * dt);
      rel.tension = clamp01(rel.tension - treatyDef(content, rel.treaty.kind).tensionRelief * dt);
    } else {
      rel.trust = approach(rel.trust, d.startTrust, d.trustRate * dt);
    }
    if (inSameBloc(state, rel.a, rel.b)) {
      rel.tension = clamp01(rel.tension - d.blocTensionRelief * dt);
    }
    // A war between treaty partners ends the treaty.
    if (rel.treaty && warBetween(state, rel.a, rel.b)) {
      const breaker = byId.get(rel.treaty.by === rel.a ? rel.b : rel.a) as Nation;
      breakTreaty(breaker, rel, content, true);
    }
  }
  for (const n of liveNations(state)) {
    n.diplomacy.betrayal = Math.max(0, n.diplomacy.betrayal - d.betrayalFadePerYear * dt);
    const expiry = Math.ceil(d.offerExpiryYears / dt);
    n.diplomacy.offers = n.diplomacy.offers.filter((o) => state.tick - o.since < expiry);
    n.diplomacy.pactOffers = n.diplomacy.pactOffers.filter((o) => state.tick - o.since < expiry);
  }
  const every = Math.max(1, Math.round(d.blocCheckEveryYears / dt));
  if (state.tick % every === 0) updateBlocs(state, content);
}

function components(state: GameState, linked: (r: Relation) => boolean): NationId[][] {
  const parent = new Map(liveNations(state).map((n) => [n.id, n.id]));
  const find = (x: NationId): NationId => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r) as NationId;
    return r;
  };
  for (const r of state.relations) {
    if (!linked(r)) continue;
    parent.set(find(r.a), find(r.b));
  }
  const groups = new Map<NationId, NationId[]>();
  for (const n of liveNations(state)) {
    const root = find(n.id);
    groups.set(root, [...(groups.get(root) ?? []), n.id]);
  }
  return [...groups.values()].map((g) => g.sort());
}

/** Blocs: three or more nations joined by alliances (alliance bloc) or trade deals (trade bloc). */
export function updateBlocs(state: GameState, content: Content): void {
  const min = content.balance.diplomacy.blocMinMembers;
  const found: { kind: Bloc['kind']; members: NationId[] }[] = [];
  const allied = components(
    state,
    (r) => r.treaty !== null && treatyDef(content, r.treaty.kind).rank >= 3,
  );
  for (const g of allied) if (g.length >= min) found.push({ kind: 'alliance', members: g });
  const traders = components(state, (r) => r.deal && r.embargo === null && r.opinion >= 0.6);
  for (const g of traders) if (g.length >= min) found.push({ kind: 'trade', members: g });

  const next: Bloc[] = [];
  const used = new Set<string>();
  for (const f of found) {
    let best: Bloc | undefined;
    let bestOverlap = 0;
    for (const bl of state.blocs) {
      if (bl.kind !== f.kind || used.has(bl.id)) continue;
      const overlap = bl.members.filter((m) => f.members.includes(m)).length;
      if (overlap > bestOverlap) {
        best = bl;
        bestOverlap = overlap;
      }
    }
    if (best && bestOverlap * 2 >= Math.max(best.members.length, f.members.length)) {
      used.add(best.id);
      next.push({ ...best, members: f.members });
      continue;
    }
    const leader = f.members
      .map((id) => nationOf(state, id))
      .sort((x, y) => y.lastTick.output - x.lastTick.output || (x.id < y.id ? -1 : 1))[0] as Nation;
    next.push({
      id: `${f.kind}@${state.tick}:${f.members[0]}`,
      kind: f.kind,
      name: f.kind === 'alliance' ? `${leader.name} Pact` : `${leader.name} Trade Union`,
      members: f.members,
      founded: state.tick,
    });
  }
  state.blocs = next;
}
