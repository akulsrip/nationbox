import { undergroundDecay } from './regime';
import type { Rng } from '../core/rng';
import { Rng as RngClass } from '../core/rng';
import { clamp01 } from '../core/math';
import type { Content } from '../content/types';
import type { FactionId, LawCategoryId } from '../content/types';
import type { GameOver, GameState, Nation, Opposition } from '../state/types';
import { cloneData } from '../core/clone';
import { yearsPerTick } from './economy';
import { lawCategory } from './laws';
import { ticksPerYear } from './parliament';
import { replaceLeader, yearOf } from './leaders';

/**
 * PLACEHOLDER opposition play (data/balance.json "opposition"; docs/opposition.md). A democratic
 * player voted out of office leads the opposition of the nation they ruled: the AI takes over the
 * nation with a new leader, and the player works on their standing (support) to win the next election.
 */

export const OPPOSITION_ACTIONS = [
  'campaign',
  'exposeScandal',
  'opposeLaw',
  'strikeDeal',
  'callConfidenceVote',
] as const;

/** The opposition a voted-out player leads in this nation, if any. */
export function oppositionOf(
  state: Pick<GameState, 'oppositions'>,
  nationId: string,
): Opposition | null {
  return state.oppositions.find((o) => o.nationId === nationId) ?? null;
}

/** The latest fall (coup or assassination) of a human ruler of this nation, if any. */
export function gameOverOf(state: Pick<GameState, 'gameOvers'>, nationId: string): GameOver | null {
  for (let i = state.gameOvers.length - 1; i >= 0; i--) {
    const g = state.gameOvers[i] as GameOver;
    if (g.nationId === nationId) return g;
  }
  return null;
}

/** The nation an opposition leader shadows (the government they oppose), if that nation is in opposition. */
export function governmentOf(state: GameState, nationId: string): Nation | undefined {
  return oppositionOf(state, nationId) ? state.nations.find((n) => n.id === nationId) : undefined;
}

/** The player's leader loses an election: the nation goes to the AI and the player leads the opposition. */
export function voteOut(state: GameState, nation: Nation, rng: Rng, content: Content): void {
  const b = content.balance.opposition;
  const leader = cloneData(nation.leader);
  replaceLeader(state, nation, 'election', rng, content);
  nation.aiControlled = true;
  nation.aiCover = false;
  state.oppositions = state.oppositions.filter((o) => o.nationId !== nation.id);
  state.oppositions.push({
    nationId: nation.id,
    leader,
    sinceTick: state.tick,
    support: b.startSupport,
    politicalCapital: b.startCapital,
    deals: [],
    lastExposeTick: -1e9,
    lastConfidenceTick: -1e9,
    opposed: {},
    lost: 0,
    backlashes: [],
  });
}

/** Election win chance for the opposition leader. */
export function winChance(state: GameState, nation: Nation, content: Content): number {
  const o = oppositionOf(state, nation.id) as Opposition;
  return winChanceFor(o.support, nation.parliament.mandate, o.deals.length, content);
}

/**
 * Support settles at 1 - mandate, so that is the fair baseline (a coin flip); a popular
 * government (mandate above 0.5) also keeps an incumbency edge, and deals add a bonus.
 */
export function winChanceFor(
  support: number,
  mandate: number,
  deals: number,
  content: Content,
): number {
  const b = content.balance.opposition;
  const raw =
    b.baseChance +
    b.winSlope * (support - (1 - mandate)) -
    b.incumbentEdge * Math.max(0, mandate - 0.5) +
    b.dealBonus * deals;
  return Math.min(b.winMax, Math.max(b.winMin, raw));
}

/** The opposition leader wins the election: back in office, the AI steps aside. */
export function winBack(state: GameState, nation: Nation, rng: Rng, content: Content): void {
  const o = oppositionOf(state, nation.id) as Opposition;
  replaceLeader(state, nation, 'election', rng, content);
  nation.leader = { ...cloneData(o.leader), sinceYear: yearOf(state), cause: 'election' };
  nation.traits = { ...nation.leader.traits };
  nation.aiControlled = false;
  nation.aiCover = false;
  state.oppositions = state.oppositions.filter((x) => x !== o);
}

/** An election was held in the shadowed nation. Returns true when the player won it. */
export function resolveElection(
  state: GameState,
  nation: Nation,
  rng: Rng,
  content: Content,
): boolean {
  const o = oppositionOf(state, nation.id);
  if (!o) return false;
  if (rng.next() < winChance(state, nation, content)) {
    winBack(state, nation, rng, content);
    return true;
  }
  o.lost += 1;
  o.support = clamp01(o.support * (1 - content.balance.opposition.defeatLoss));
  o.deals = [];
  return false;
}

/** One tick of every opposition: capital, support drift and delayed backlashes. */
export function updateOpposition(state: GameState, content: Content): void {
  if (state.oppositions.length === 0) return;
  const b = content.balance.opposition;
  const dt = yearsPerTick(state);
  // An opposition whose nation is gone (annexed) ends with it.
  state.oppositions = state.oppositions.filter((o) =>
    state.nations.some((n) => n.id === o.nationId),
  );
  for (const o of state.oppositions) {
    const gov = state.nations.find((n) => n.id === o.nationId) as Nation;
    o.politicalCapital = Math.min(b.capitalCap, o.politicalCapital + b.capitalPerYear * dt);
    if (gov.government !== 'democracy') {
      // The ballot is gone: the opposition is underground and its support wears away.
      o.support = clamp01(o.support * (1 - undergroundDecay(state, content)));
    } else {
      const target = clamp01(1 - gov.parliament.mandate);
      o.support = clamp01(o.support + (target - o.support) * Math.min(1, b.driftPerYear * dt));
    }
    for (const back of o.backlashes.filter((x) => x.at <= state.tick)) {
      o.support = clamp01(o.support - back.amount);
    }
    o.backlashes = o.backlashes.filter((x) => x.at > state.tick);
  }
}

type Result = { ok: true } | { ok: false; reason: string };

function spend(o: Opposition, cost: number): Result {
  if (o.politicalCapital < cost) {
    return { ok: false, reason: `needs ${cost} political capital` };
  }
  o.politicalCapital -= cost;
  return { ok: true };
}

function nudgeApproval(gov: Nation, amount: number, only?: FactionId[]): void {
  for (const f of gov.factions) {
    if (!only || only.includes(f.id)) f.approval = clamp01(f.approval - amount);
  }
}

/** Is there a real scandal in the government right now? */
export function realScandal(gov: Nation, content: Content): boolean {
  const list = content.balance.opposition.scandalTemplates;
  return gov.events.pending.some((e) => list.includes(e.template));
}

export type OppositionAction =
  | { type: 'campaign'; nationId: string }
  | { type: 'exposeScandal'; nationId: string }
  | { type: 'opposeLaw'; nationId: string; category: LawCategoryId }
  | { type: 'strikeDeal'; nationId: string; faction: FactionId }
  | { type: 'callConfidenceVote'; nationId: string };

/** Apply one opposition action. Fails unless the player is the opposition of that nation. */
export function applyOppositionAction(
  state: GameState,
  action: OppositionAction,
  content: Content,
): Result {
  const o = oppositionOf(state, action.nationId);
  const gov = governmentOf(state, action.nationId);
  if (!o || !gov) {
    return { ok: false, reason: 'you are not the opposition of that nation' };
  }
  const b = content.balance.opposition;
  const tpy = ticksPerYear(state);
  const rng = RngClass.fromSeed('opposition', state.seed, state.tick, action.type);
  switch (action.type) {
    case 'campaign': {
      const paid = spend(o, b.campaignCost);
      if (!paid.ok) return paid;
      o.support = clamp01(o.support + b.campaignGain * (1 - o.support));
      return { ok: true };
    }
    case 'exposeScandal': {
      if (state.tick - o.lastExposeTick < b.exposeCooldownYears * tpy) {
        return { ok: false, reason: 'you exposed something too recently' };
      }
      const real = realScandal(gov, content);
      const paid = spend(o, real ? b.exposeCostReal : b.exposeCostFalse);
      if (!paid.ok) return paid;
      o.lastExposeTick = state.tick;
      if (real) {
        o.support = clamp01(o.support + b.exposeGainReal * (1 - o.support));
        nudgeApproval(gov, b.exposeApprovalReal);
      } else if (rng.next() < b.falseBackfireChance) {
        o.support = clamp01(o.support - b.backfireLoss);
        o.backlashes.push({ at: state.tick + tpy, amount: b.backfireLoss });
      } else {
        o.support = clamp01(o.support + b.exposeGainFalse * (1 - o.support));
        nudgeApproval(gov, b.exposeApprovalFalse);
      }
      return { ok: true };
    }
    case 'opposeLaw': {
      const law = gov.laws[action.category];
      if (!law) return { ok: false, reason: `unknown law ${action.category}` };
      if ((state.tick - law.since) / tpy > b.opposeWindowYears || law.since <= 0) {
        return { ok: false, reason: 'that law was not changed recently' };
      }
      if ((o.opposed[action.category] ?? -1) >= law.since) {
        return { ok: false, reason: 'you already opposed that change' };
      }
      const paid = spend(o, b.opposeCost);
      if (!paid.ok) return paid;
      o.opposed[action.category] = law.since;
      const def = lawCategory(content, action.category);
      const now = (def.levels[law.level]?.stance ?? {}) as Partial<Record<FactionId, number>>;
      const was = (def.levels[law.from]?.stance ?? {}) as Partial<Record<FactionId, number>>;
      const losers = gov.factions
        .filter((f) => (now[f.id] ?? 0) - (was[f.id] ?? 0) < -0.05)
        .map((f) => f.id);
      nudgeApproval(gov, b.opposeApproval, losers);
      o.support = clamp01(o.support + b.opposeGain * (1 - o.support));
      return { ok: true };
    }
    case 'strikeDeal': {
      if (!gov.factions.some((f) => f.id === action.faction)) {
        return { ok: false, reason: `unknown faction ${action.faction}` };
      }
      if (o.deals.includes(action.faction)) return { ok: false, reason: 'deal already struck' };
      if (o.deals.length >= b.maxDeals) return { ok: false, reason: 'too many deals' };
      const paid = spend(o, b.dealCost);
      if (!paid.ok) return paid;
      o.deals.push(action.faction);
      return { ok: true };
    }
    case 'callConfidenceVote': {
      if (gov.government !== 'democracy') return { ok: false, reason: 'only a democracy has one' };
      if (state.tick - o.lastConfidenceTick < b.confidenceCooldownYears * tpy) {
        return { ok: false, reason: 'you called one too recently' };
      }
      const paid = spend(o, b.confidenceCost);
      if (!paid.ok) return paid;
      o.lastConfidenceTick = state.tick;
      const chance = Math.min(
        0.9,
        Math.max(0.05, winChanceFor(o.support, gov.parliament.mandate, o.deals.length, content)),
      );
      if (rng.next() < chance) {
        gov.parliament.nextElection = state.tick;
      } else {
        o.support = clamp01(o.support - b.confidenceFailLoss);
      }
      return { ok: true };
    }
  }
}
