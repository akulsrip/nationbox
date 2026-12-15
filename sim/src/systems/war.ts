import { aiPeaceTerms, annexCost, annexNation, cannotAnnexByWar } from './annex';
import { liveNations } from './annex';
import type { PeaceTerms } from './annex';
import { humanRuledNation } from './humanRuled';
import { makePuppet } from './pacts';
import { airSeaRound, airShare, partisanLoad, updateBlockades, updateOccupation } from './fleets';
import { DAYS_PER_TICK } from '../core/calendar';
import { clamp, clamp01 } from '../core/math';
import type { Content, UnitDef, UnitId } from '../content/types';
import type {
  CasusBelli,
  GameState,
  Nation,
  NationId,
  Relation,
  War,
  WarOrders,
} from '../state/types';
import type { Province } from '../worldgen/types';
import { claimedShare } from './cultures';
import { yearsPerTick } from './economy';
import { techMultiplier } from './research';
import { rebelSupplyLoss } from './rebels';
import { assignCommanders, commanderEffect, recordBattle } from './generals';
import { Rng } from '../core/rng';

const UNIT_IDS: readonly UnitId[] = ['infantry', 'armour', 'artillery', 'motorised'];

/**
 * PLACEHOLDER war layer (see docs/war.md and data/balance.json "war"). Forces follow military
 * industry; wars are fought along fronts, the pairs of adjacent provinces held by opposite
 * sides; provinces fall when attacks overcome their defence; war score drives peace.
 */

export function emptyForces(): Record<UnitId, number> {
  return { infantry: 0, armour: 0, artillery: 0, motorised: 0 };
}

/**
 * The mix of newly built divisions for a nation with these techs: each unlocked type's
 * buildShare, scaled so the shares sum to 1 (a locked type's share goes to the others).
 */
export function buildMix(techs: readonly string[], content: Content): Map<UnitId, number> {
  const open = content.units.filter((u) => !u.requiresTech || techs.includes(u.requiresTech));
  const sum = open.reduce((a, u) => a + u.buildShare, 0) || 1;
  const out = new Map<UnitId, number>();
  for (const u of open) out.set(u.id, u.buildShare / sum);
  return out;
}

/** Divisions a nation keeps in peacetime, in the mix its techs allow. */
export function initialForces(
  military: number,
  techs: readonly string[],
  content: Content,
): Record<UnitId, number> {
  const total = military * content.balance.war.divisionsPerMilitaryIndustry;
  const out = emptyForces();
  for (const [id, share] of buildMix(techs, content)) out[id] = total * share;
  return out;
}

export function totalForces(nation: Nation): number {
  return UNIT_IDS.reduce((a, id) => a + nation.forces[id], 0);
}

function unit(content: Content, id: UnitId): UnitDef {
  return content.units.find((u) => u.id === id) as UnitDef;
}

/** Attack and defence of a nation's whole force, before stance, terrain and supply. */
export function forceStrength(
  nation: Nation,
  content: Content,
): { attack: number; defence: number } {
  let attack = 0;
  let defence = 0;
  for (const id of UNIT_IDS) {
    const u = unit(content, id);
    attack += nation.forces[id] * u.attack;
    defence += nation.forces[id] * u.defence;
  }
  return {
    attack: attack * techMultiplier(nation, 'attack', content),
    defence: defence * techMultiplier(nation, 'defence', content),
  };
}

/** A single number for comparing two nations' armies. */
export function armyStrength(nation: Nation, content: Content): number {
  const s = forceStrength(nation, content);
  return (s.attack + s.defence) / 2;
}

/**
 * Forces follow military industry: they grow toward divisionsPerMilitaryIndustry x industry
 * (limited by manpower, ore and fuel on hand) and are disbanded when industry shrinks.
 * Mutates `nation` (the caller owns a clone).
 */
export function updateForces(state: GameState, nation: Nation, content: Content): void {
  const w = content.balance.war;
  const dt = yearsPerTick(state);
  const atWar = warsOf(state, nation.id).length > 0;
  // Mobilisation: at war the target is higher and divisions are rebuilt faster.
  const target =
    nation.resources.industry.military *
    w.divisionsPerMilitaryIndustry *
    (atWar ? 1 + w.mobilisationTargetBonus : 1);
  const total = totalForces(nation);
  if (total > target) {
    const keep = target / Math.max(1e-9, total);
    // Disband slowly (about a fifth of the excess a year), so a dip in industry does not wipe the army.
    const factor = 1 - (1 - keep) * Math.min(1, 0.2 * dt);
    for (const id of UNIT_IDS) nation.forces[id] *= factor;
    return;
  }
  const wanted =
    (target - total) *
    Math.min(
      1,
      w.buildRatePerYear *
        (atWar ? w.mobilisationBuildFactor * techMultiplier(nation, 'mobilisation', content) : 1) *
        dt,
    );
  if (wanted <= 0) return;
  // What one new division of the standard mix costs.
  let manpower = 0;
  let ore = 0;
  let fuel = 0;
  const mix = buildMix(nation.research.techs, content);
  for (const u of content.units) {
    const share = mix.get(u.id) ?? 0;
    manpower += share * u.manpower;
    ore += share * u.ore;
    fuel += share * u.fuel;
  }
  let n = wanted;
  if (manpower > 0) n = Math.min(n, nation.resources.manpower / manpower);
  if (ore > 0) n = Math.min(n, nation.stockpile.ore / ore);
  if (fuel > 0) n = Math.min(n, nation.stockpile.fuel / fuel);
  if (!(n > 0)) return;
  nation.resources.manpower = Math.max(0, nation.resources.manpower - n * manpower);
  nation.stockpile.ore = Math.max(0, nation.stockpile.ore - n * ore);
  nation.stockpile.fuel = Math.max(0, nation.stockpile.fuel - n * fuel);
  for (const [id, share] of mix) nation.forces[id] += n * share;
}

// --- Queries -------------------------------------------------------------------------------

/** Years since the world was last at war (0 while a war is on; since the start if none ended). */
export function calmYears(state: GameState, content: Content): number {
  if (state.wars.length > 0) return 0;
  const dpt = DAYS_PER_TICK[state.config.tickLength];
  const truce = Math.round((content.balance.war.truceYears * 365) / dpt);
  let lastEnd = 0;
  for (const r of state.relations)
    if (r.truceUntil > 0) lastEnd = Math.max(lastEnd, r.truceUntil - truce);
  return ((state.tick - lastEnd) * dpt) / 365;
}

export function warBetween(state: GameState, a: NationId, b: NationId): War | undefined {
  return state.wars.find(
    (w) => (w.attacker === a && w.defender === b) || (w.attacker === b && w.defender === a),
  );
}

export function atWar(state: GameState, a: NationId, b: NationId): boolean {
  return warBetween(state, a, b) !== undefined;
}

export function warsOf(state: GameState, id: NationId): War[] {
  return state.wars.filter((w) => w.attacker === id || w.defender === id);
}

export function enemyOf(war: War, id: NationId): NationId {
  return war.attacker === id ? war.defender : war.attacker;
}

function sideOf(war: War, id: NationId): 'attacker' | 'defender' {
  return war.attacker === id ? 'attacker' : 'defender';
}

/** Who owns each province (index = province id), as nation ids. */
function owners(state: GameState): NationId[] {
  const out = new Array<NationId>(state.map.provinces.length).fill('');
  for (const n of liveNations(state)) for (const id of n.provinces) out[id] = n.id;
  return out;
}

function controller(state: GameState, owner: readonly NationId[], p: number): NationId {
  return state.provinceState[p]?.occupier ?? (owner[p] as NationId);
}

/** One front: a province held by `a` next to one held by `b` (a is the war's attacker side). */
export interface FrontPair {
  /** Province held by the war's attacker. */
  a: number;
  /** Province held by the war's defender. */
  d: number;
  weight: number;
  strait: boolean;
}

/** The fronts of a war: every pair of adjacent provinces held by opposite sides. */
export function frontPairs(state: GameState, war: War, content: Content): FrontPair[] {
  const owner = owners(state);
  const w = content.balance.war;
  const pairs: FrontPair[] = [];
  state.map.provinces.forEach((p: Province) => {
    if (controller(state, owner, p.id) !== war.attacker) return;
    for (const n of p.neighbours) {
      if (controller(state, owner, n.id) === war.defender)
        pairs.push({ a: p.id, d: n.id, weight: n.border, strait: false });
    }
    for (const s of p.seaLinks) {
      if (controller(state, owner, s) === war.defender)
        pairs.push({ a: p.id, d: s, weight: w.straitWeight, strait: true });
    }
  });
  return pairs;
}

/** Enemy-held provinces next to `id`'s forces: the places an advance could be aimed at. */
export function objectiveCandidates(
  state: GameState,
  war: War,
  id: NationId,
  content: Content,
): number[] {
  const side = sideOf(war, id);
  const set = new Set<number>();
  for (const pair of frontPairs(state, war, content))
    set.add(side === 'attacker' ? pair.d : pair.a);
  return [...set].sort((x, y) => x - y);
}

function provincePopulation(state: GameState, p: number): number {
  return (state.map.provinces[p] as Province).population;
}

/**
 * War score from `id`'s view, -1..1: the population-weighted share of the enemy's provinces it
 * holds, minus the share of its own provinces the enemy holds.
 */
export function warScore(state: GameState, war: War, id: NationId): number {
  const enemy = enemyOf(war, id);
  const mine = state.nations.find((n) => n.id === id) as Nation;
  const theirs = state.nations.find((n) => n.id === enemy) as Nation;
  const share = (nation: Nation, holder: NationId): number => {
    let held = 0;
    let all = 0;
    for (const p of nation.provinces) {
      const pop = provincePopulation(state, p);
      all += pop;
      if (state.provinceState[p]?.occupier === holder) held += pop;
    }
    return all > 0 ? held / all : 0;
  };
  return share(theirs, id) - share(mine, enemy);
}

/** Share of a nation's provinces that are occupied by an enemy, 0..1. */
export function occupiedShare(state: GameState, nation: Nation): number {
  let held = 0;
  for (const p of nation.provinces) {
    const o = state.provinceState[p]?.occupier;
    if (o && o !== nation.id) held += 1;
  }
  return nation.provinces.length > 0 ? held / nation.provinces.length : 0;
}

export function yearsAtWar(state: GameState, war: War): number {
  return ((state.tick - war.startTick) * DAYS_PER_TICK[state.config.tickLength]) / 365;
}

// --- Declaring war -------------------------------------------------------------------------

/** The best casus belli `nation` has against `target`: an old grudge or a claim on its land. */
export function casusBelliAgainst(
  state: GameState,
  nation: Nation,
  target: Nation,
  content: Content,
): CasusBelli {
  const rel = relationOf(state, nation.id, target.id);
  const threshold = content.balance.war.casusBelliThreshold;
  const grudge = rel ? (rel.a === nation.id ? rel.grudge.a : rel.grudge.b) : 0;
  const claims = claimedShare(state, nation, target);
  if (claims >= threshold) return 'claim';
  if (grudge >= threshold) return 'grudge';
  return 'none';
}

export function relationOf(state: GameState, a: NationId, b: NationId): Relation | undefined {
  return state.relations.find((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
}

/** Can `id` declare war on `target` right now? Returns a reason when not. */
export function cannotDeclare(
  state: GameState,
  nation: Nation,
  target: Nation,
  content: Content,
): string | null {
  if (nation.id === target.id) return 'cannot declare war on itself';
  const rel = relationOf(state, nation.id, target.id);
  if (!rel || (rel.border <= 0 && rel.seaLinks <= 0)) return 'no land or strait border';
  if (warBetween(state, nation.id, target.id)) return 'already at war';
  if (nation.overlord === target.id) return 'cannot attack your overlord';
  if (target.overlord === nation.id) return 'cannot attack your puppet';
  if (nation.overlord && !warBetween(state, nation.overlord, target.id)) {
    return "a puppet only fights its overlord's wars";
  }
  if (state.tick < rel.truceUntil) return 'truce in force';
  const cost = declarationCost(state, nation, target, content);
  if (nation.resources.politicalCapital < cost) return `needs ${cost} political capital`;
  return null;
}

export function declarationCost(
  state: GameState,
  nation: Nation,
  target: Nation,
  content: Content,
): number {
  const w = content.balance.war;
  return (
    w.declareCost +
    (casusBelliAgainst(state, nation, target, content) === 'none' ? w.noCasusBelliCost : 0)
  );
}

const DEFAULT_ORDERS: Record<'attacker' | 'defender', WarOrders> = {
  attacker: { stance: 'advance', airMission: 'support', objective: null },
  defender: { stance: 'defend', airMission: 'support', objective: null },
};

/** Start a war. The caller has checked cannotDeclare and paid the political capital. */
export function startWar(
  state: GameState,
  nation: Nation,
  target: Nation,
  content: Content,
  forced?: CasusBelli,
): War {
  const w = content.balance.war;
  const cb = forced ?? casusBelliAgainst(state, nation, target, content);
  const war: War = {
    id: `${nation.id}>${target.id}@${state.tick}`,
    attacker: nation.id,
    defender: target.id,
    startTick: state.tick,
    annexSince: null,
    casusBelli: cb,
    orders: {
      attacker: { ...DEFAULT_ORDERS.attacker },
      defender: { ...DEFAULT_ORDERS.defender },
    },
    losses: { attacker: 0, defender: 0 },
    commanders: { attacker: null, defender: null },
  };
  state.wars.push(war);
  if (cb === 'none') {
    nation.resources.warSupport = clamp01(nation.resources.warSupport - w.noCasusBelliWarSupport);
  }
  const rel = relationOf(state, nation.id, target.id);
  if (rel) rel.tension = Math.max(rel.tension, w.warTension);
  return war;
}

// --- Peace ---------------------------------------------------------------------------------

/**
 * Would the other side accept a peace proposed by `proposer`? A side that is winning can impose
 * terms; a side that is losing is accepted when the winner is war-weary or the war has dragged
 * on. Pure; the AI uses it to avoid proposals that would be refused.
 */
export function peaceAcceptable(
  state: GameState,
  war: War,
  proposer: NationId,
  content: Content,
): boolean {
  const p = content.balance.war.peace;
  const other = state.nations.find((n) => n.id === enemyOf(war, proposer)) as Nation;
  const score = warScore(state, war, proposer);
  // A winner can only impose terms on an enemy that has given up: its people no longer back the
  // war, or it has run out of manpower or of army.
  if (score >= p.winScore) return brokenWill(state, other, content);
  // A loser is heard when the winner is war-weary, or after a long stalemate.
  if (score <= -p.winScore) return other.resources.warSupport < p.winnerWarSupport;
  return yearsAtWar(state, war) >= p.stalemateYears;
}

/** Has this nation lost the will or the means to go on fighting? */
export function brokenWill(state: GameState, nation: Nation, content: Content): boolean {
  void state;
  const w = content.balance.war;
  const e = content.balance.economy;
  if (nation.resources.warSupport < w.peace.surrenderWarSupport) return true;
  const pool = nation.population * e.conscriptableShare;
  if (pool > 0 && nation.resources.manpower / pool < w.peace.exhaustedManpowerShare) return true;
  const wanted = nation.resources.industry.military * w.divisionsPerMilitaryIndustry;
  return wanted > 0 && totalForces(nation) / wanted < w.peace.exhaustedForcesShare;
}

/**
 * End a war. The side with the higher score (at least winScore) takes the provinces it occupies,
 * except the loser's capital and never leaving the loser fewer than minProvincesLeft. Every
 * occupation between the pair is lifted. A truce follows, and the loser's grudge grows.
 */
export function makePeace(state: GameState, war: War, content: Content, terms?: PeaceTerms): void {
  const p = content.balance.war.peace;
  const attScore = warScore(state, war, war.attacker);
  const winnerId =
    attScore >= p.winScore ? war.attacker : -attScore >= p.winScore ? war.defender : null;
  const pair = new Set([war.attacker, war.defender]);
  if (winnerId) {
    const winner = state.nations.find((n) => n.id === winnerId) as Nation;
    const loser = state.nations.find((n) => n.id === enemyOf(war, winnerId)) as Nation;
    let chosen = terms;
    if (!chosen && !humanRuledNation(winner)) {
      // The AI picks its terms (and pays for an annexation) with logged reasons.
      const pickTerms = aiPeaceTerms(state, war, winner, loser, content);
      chosen = pickTerms.terms;
      winner.recentDecisions.push(pickTerms.record);
      if (chosen === 'annex')
        winner.resources.politicalCapital -= annexCost(winner, loser, content);
    }
    if (chosen === 'annex' && cannotAnnexByWar(state, war, winnerId, content) !== null) {
      chosen = undefined;
    }
    if (chosen === 'annex') {
      annexNation(state, winner, loser, content);
    } else {
      const taken = loser.provinces
        .filter((id) => id !== loser.capital && state.provinceState[id]?.occupier === winner.id)
        .sort((x, y) => provincePopulation(state, y) - provincePopulation(state, x) || x - y);
      let moved = 0;
      for (const id of taken) {
        if (loser.provinces.length - moved <= p.minProvincesLeft) break;
        transferProvince(state, id, loser, winner);
        moved += 1;
      }
      const wantsPuppet =
        chosen === undefined
          ? Math.abs(attScore) >= content.balance.pacts.puppetWinScore
          : chosen === 'puppet' && Math.abs(attScore) >= content.balance.pacts.puppetWinScore;
      if (attScore !== 0 && wantsPuppet && !loser.overlord && !winner.overlord) {
        makePuppet(state, winner, loser);
      }
    }
    const rel = relationOf(state, winner.id, loser.id);
    if (rel) {
      if (rel.a === loser.id) rel.grudge.a = clamp01(rel.grudge.a + p.grudgePerLoss);
      else rel.grudge.b = clamp01(rel.grudge.b + p.grudgePerLoss);
    }
  }
  state.provinceState.forEach((ps, id) => {
    const owner = state.nations.find((n) => n.provinces.includes(id));
    if (ps.occupier && pair.has(ps.occupier) && owner && pair.has(owner.id)) {
      ps.occupier = null;
      ps.progress = 0;
      ps.entrench = 0;
      ps.resistance = 0;
    }
  });
  state.wars = state.wars.filter((w) => w.id !== war.id);
  const rel = relationOf(state, war.attacker, war.defender);
  if (rel) {
    rel.tension = Math.min(rel.tension, p.tensionAfterPeace);
    rel.truceUntil =
      state.tick +
      Math.round((content.balance.war.truceYears * 365) / DAYS_PER_TICK[state.config.tickLength]);
  }
  refreshRelations(state, content);
}

/** Move a province (and its share of the population) from one nation to another. */
export function transferProvince(state: GameState, id: number, from: Nation, to: Nation): void {
  const pop = provincePopulation(state, id);
  const fromTotal = from.provinces.reduce((a, p) => a + provincePopulation(state, p), 0);
  const moved = fromTotal > 0 ? (from.population * pop) / fromTotal : 0;
  from.provinces = from.provinces.filter((p) => p !== id);
  to.provinces.push(id);
  from.population = Math.max(0.1, from.population - moved);
  to.population += moved;
  const ps = state.provinceState[id];
  if (ps) {
    ps.occupier = null;
    ps.progress = 0;
    ps.entrench = 0;
    ps.resistance = 0;
  }
}

/**
 * After provinces change hands: recompute each relation's border and strait counts, and add a
 * relation for any pair that now touches and had none.
 */
export function refreshRelations(state: GameState, content: Content): void {
  const owner = owners(state);
  const index = new Map(liveNations(state).map((n, i) => [n.id, i]));
  const geo = new Map<string, { border: number; seaLinks: number }>();
  const key = (a: NationId, b: NationId): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const p of state.map.provinces) {
    const a = owner[p.id] as NationId;
    for (const n of p.neighbours) {
      const b = owner[n.id] as NationId;
      if (a < b) {
        const g = geo.get(key(a, b)) ?? { border: 0, seaLinks: 0 };
        g.border += n.border;
        geo.set(key(a, b), g);
      }
    }
    for (const s of p.seaLinks) {
      const b = owner[s] as NationId;
      if (a < b) {
        const g = geo.get(key(a, b)) ?? { border: 0, seaLinks: 0 };
        g.seaLinks += 1;
        geo.set(key(a, b), g);
      }
    }
  }
  for (const r of state.relations) {
    const g = geo.get(key(r.a, r.b));
    r.border = g?.border ?? 0;
    r.seaLinks = g?.seaLinks ?? 0;
    if (r.border > 0) r.distance = 0;
  }
  for (const [k, g] of geo) {
    if (g.border <= 0 && g.seaLinks <= 0) continue;
    const [a, b] = k.split('|') as [NationId, NationId];
    if (state.relations.some((r) => r.a === a && r.b === b)) continue;
    state.relations.push({
      a,
      b,
      tension: content.balance.interactions.tensionMean,
      opinion:
        content.balance.diplomacy.opinionBase +
        content.balance.diplomacy.opinionPerTension * content.balance.interactions.tensionMean,
      trust: content.balance.diplomacy.startTrust,
      treaty: null,
      pacts: [],
      grudge: { a: 0, b: 0 },
      trade: 0,
      deal: false,
      embargo: null,
      truceUntil: 0,
      border: g.border,
      seaLinks: g.seaLinks,
      distance: 0,
    });
  }
  state.relations.sort(
    (x, y) =>
      (index.get(x.a) as number) - (index.get(y.a) as number) ||
      (index.get(x.b) as number) - (index.get(y.b) as number),
  );
}

// --- Combat --------------------------------------------------------------------------------

/** Supply 0..1: ore and fuel on hand, hurt by lost territory. */
function supplyOf(state: GameState, nation: Nation, content: Content): number {
  const w = content.balance.war;
  const sat = nation.lastTick.resources.satisfaction;
  const base = Math.min(1, ((sat.ore + sat.fuel) / 2) * techMultiplier(nation, 'supply', content));
  // Supply thins as armies advance: every province held abroad stretches the lines.
  let abroad = 0;
  for (const ps of state.provinceState) {
    if (ps.occupier === nation.id) abroad += 1;
  }
  const stretch = Math.min(w.maxAdvanceSupplyPenalty, w.advanceSupplyPenalty * abroad);
  const partisans = partisanLoad(state, nation.id).mean * w.occupation.supplyPenalty;
  return clamp(
    base *
      (1 - w.occupiedSupplyPenalty * occupiedShare(state, nation)) *
      (1 - stretch) *
      (1 - partisans) *
      (1 - rebelSupplyLoss(state, nation, content)),
    w.minSupply,
    1,
  );
}

/**
 * Resolve one round of combat for every war, then wear down war support and apply the
 * political costs of war. Called once per tick; combat itself runs every combatEveryDays.
 * Mutates `state` (the caller owns a clone).
 */
export function updateWars(state: GameState, content: Content): void {
  updateBlockades(state, content);
  updateOccupation(state, content);
  if (state.wars.length === 0) return;
  const w = content.balance.war;
  const dpt = DAYS_PER_TICK[state.config.tickLength];
  const dtYears = dpt / 365;
  assignCommanders(state, content);
  const owner = owners(state);
  const nationOf = (id: NationId): Nation => state.nations.find((n) => n.id === id) as Nation;

  // Tension stays high between nations at war.
  for (const war of state.wars) {
    const rel = relationOf(state, war.attacker, war.defender);
    if (rel) rel.tension = Math.max(rel.tension, w.warTension);
  }

  const combatRound = state.tick % Math.max(1, Math.round(w.combatEveryDays / dpt)) === 0;
  const k = w.combatEveryDays / 7;
  const lossesBefore = new Map<NationId, number>();
  const forcesBefore = new Map<NationId, number>();
  for (const n of liveNations(state)) forcesBefore.set(n.id, totalForces(n));

  if (combatRound) {
    for (const war of [...state.wars]) {
      const att = nationOf(war.attacker);
      const def = nationOf(war.defender);
      const pairs = frontPairs(state, war, content);
      if (pairs.length === 0) continue;
      const warCount = (n: Nation): number => Math.max(1, warsOf(state, n.id).length);
      const strength = (
        n: Nation,
        side: 'attacker' | 'defender',
      ): { attack: number; defence: number } => {
        const s = forceStrength(n, content);
        const c = commanderEffect(n, war.commanders[side], content);
        const f =
          (supplyOf(state, n, content) * c.supply * (0.7 + 0.3 * n.resources.stability)) /
          warCount(n);
        return { attack: s.attack * f * c.attack, defence: s.defence * f * c.defence };
      };
      const sa = strength(att, 'attacker');
      const sd = strength(def, 'defender');
      // Air superiority helps the side that holds the sky (when its mission is support).
      const airA = airShare(att, def, content);
      const supportA = war.orders.attacker.airMission === 'support' ? 1 : 0;
      const supportD = war.orders.defender.airMission === 'support' ? 1 : 0;
      const gA = 1 + w.air.supportEffect * supportA * (airA - 0.5) * 2;
      const gD = 1 + w.air.supportEffect * supportD * (0.5 - airA) * 2;
      sa.attack *= gA;
      sa.defence *= gA;
      sd.attack *= gD;
      sd.defence *= gD;
      airSeaRound(war, att, def, k, content);
      // Spread each side's forces over its fronts, favouring the pairs toward its objective.
      const weights = (side: 'attacker' | 'defender'): number[] => {
        const obj = war.orders[side].objective;
        return pairs.map((pr) => {
          const target = side === 'attacker' ? pr.d : pr.a;
          return pr.weight * (obj !== null && target === obj ? w.objectiveWeight : 1);
        });
      };
      const wa = weights('attacker');
      const wd = weights('defender');
      const totalA = wa.reduce((a, b) => a + b, 0);
      const totalD = wd.reduce((a, b) => a + b, 0);
      const stA = w.stance[war.orders.attacker.stance];
      const stD = w.stance[war.orders.defender.stance];
      let lossA = 0;
      let lossD = 0;
      const attacked = new Set<number>();
      const terrain = (p: number): number =>
        1 + w.terrainDefencePerElevation * (state.map.provinces[p] as Province).elevation;
      const ent = (p: number): number =>
        1 + w.maxEntrenchBonus * (state.provinceState[p]?.entrench ?? 0);

      pairs.forEach((pr, i) => {
        const shareA = (wa[i] as number) / Math.max(1e-9, totalA);
        const shareD = (wd[i] as number) / Math.max(1e-9, totalD);
        const factor = pr.strait ? w.straitAttackFactor : 1;
        // Attackers' strength in this pair, and what holds each province.
        const attA = sa.attack * shareA * stA.attack * factor; // attacker side hits province pr.d
        const attD = sd.attack * shareD * stD.attack * factor; // defender side hits province pr.a
        const defD = sd.defence * shareD * stD.defence * terrain(pr.d) * ent(pr.d);
        const defA = sa.defence * shareA * stA.defence * terrain(pr.a) * ent(pr.a);
        lossA += w.lethality * k * (attD + (attA > 0 ? defD : 0));
        lossD += w.lethality * k * (attA + (attD > 0 ? defA : 0));
        if (attA > 0) {
          attacked.add(pr.d);
          advance(
            state,
            pr.d,
            war.attacker,
            owner[pr.d] as NationId,
            attA / Math.max(1e-6, defD),
            k,
            w,
          );
        }
        if (attD > 0) {
          attacked.add(pr.a);
          advance(
            state,
            pr.a,
            war.defender,
            owner[pr.a] as NationId,
            attD / Math.max(1e-6, defA),
            k,
            w,
          );
        }
      });
      // Entrenchment builds where a front is quiet and erodes where it is attacked.
      for (const pr of pairs) {
        for (const p of [pr.a, pr.d]) {
          const ps = state.provinceState[p];
          if (!ps) continue;
          ps.entrench = attacked.has(p)
            ? Math.max(0, ps.entrench - 0.5 * w.entrenchPerWeek * k)
            : Math.min(1, ps.entrench + w.entrenchPerWeek * k);
        }
      }
      // Apply losses, never more than maxLossShare of what a side has in this war.
      const apply = (n: Nation, loss: number, side: 'attacker' | 'defender'): void => {
        const have = totalForces(n) / warCount(n);
        const lost = Math.min(loss, have * w.maxLossShare);
        if (lost <= 0) return;
        const total = totalForces(n);
        const scale = total > 0 ? Math.max(0, 1 - lost / total) : 0;
        for (const id of UNIT_IDS) n.forces[id] *= scale;
        war.losses[side] += lost;
        lossesBefore.set(n.id, (lossesBefore.get(n.id) ?? 0) + lost);
      };
      const genRng = Rng.fromSeed('battle', state.seed, state.tick, war.id);
      recordBattle(war, 'attacker', att, lossA, lossD, genRng, content);
      recordBattle(war, 'defender', def, lossD, lossA, genRng, content);
      apply(att, lossA, 'attacker');
      apply(def, lossD, 'defender');
    }
  }

  // Political effects, every tick.
  for (const n of liveNations(state)) {
    const wars = warsOf(state, n.id);
    if (wars.length === 0) continue;
    const lost = lossesBefore.get(n.id) ?? 0;
    const before = forcesBefore.get(n.id) ?? 0;
    let support = n.resources.warSupport - w.warWearinessPerYear * dtYears * wars.length;
    if (lost > 0 && before > 0) support -= w.warSupportPerLossShare * (lost / before);
    n.resources.warSupport = clamp01(support);
    // Holding foreign land drains political capital.
    let held = 0;
    for (const ps of state.provinceState) if (ps.occupier === n.id) held += 1;
    n.resources.politicalCapital = Math.max(
      0,
      n.resources.politicalCapital -
        w.occupationPoliticalCapitalPerYear *
          held *
          dtYears *
          w.occupation.policyCapital[n.occupationPolicy],
    );
    // Partisans and a harsh policy cost the occupier stability.
    const load = partisanLoad(state, n.id);
    if (load.held > 0) {
      n.resources.stability = clamp01(
        n.resources.stability -
          dtYears *
            (w.occupation.stabilityPerYear * load.mean +
              w.occupation.policyStability[n.occupationPolicy]),
      );
    }
  }

  // Automatic surrender when a side has been overrun, else keep the wars going.
  for (const war of [...state.wars]) {
    const att = warScore(state, war, war.attacker);
    const years = ((state.tick - war.startTick) * dpt) / 365;
    const stalemate = years >= w.stalemateYears && Math.abs(att) < w.stalemateScore;
    if (Math.abs(att) >= w.peace.autoSurrenderScore || stalemate) {
      // A human winner who could annex the loser gets a while to choose the terms.
      const winnerId = att >= 0 ? war.attacker : war.defender;
      const winner = state.nations.find((n) => n.id === winnerId) as Nation;
      if (
        !stalemate &&
        humanRuledNation(winner) &&
        cannotAnnexByWar(state, war, winnerId, content) === null
      ) {
        war.annexSince ??= state.tick;
        if (
          years - ((war.annexSince - war.startTick) * dpt) / 365 <
          content.balance.annex.waitYears
        ) {
          continue;
        }
      }
      makePeace(state, war, content);
    }
  }
}

/** One side takes a step toward a province; it falls when progress reaches 1. */
function advance(
  state: GameState,
  province: number,
  attacker: NationId,
  owner: NationId,
  ratio: number,
  k: number,
  w: Content['balance']['war'],
): void {
  const ps = state.provinceState[province];
  if (!ps) return;
  if (ratio >= w.breakthroughRatio) {
    ps.progress += Math.min(w.maxAdvancePerWeek * k, w.advancePerWeek * (ratio - 1) * k);
  } else {
    ps.progress = Math.max(0, ps.progress - w.progressDecayPerWeek * k);
  }
  if (ps.progress >= 1) {
    ps.occupier = attacker === owner ? null : attacker;
    ps.progress = 0;
    ps.entrench = 0;
  }
}
