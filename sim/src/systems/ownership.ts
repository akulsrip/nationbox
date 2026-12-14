import { DAYS_PER_TICK } from '../core/calendar';
import type { Content, GovernmentType } from '../content/types';
import type { GameState, Nation, OwnershipLevel, Sector, SectorOwnership } from '../state/types';
import { SECTORS } from '../state/types';
import { clamp01 } from '../core/math';
import { warsOf } from './war';

/**
 * PLACEHOLDER ownership (data/balance.json "ownership"). Each of three sectors is private, mixed
 * or state-owned. State ownership returns a share of the sector's output to the treasury but
 * costs efficiency; in war the state can requisition (faster military build-up). One step per
 * change, with a cooldown, a political capital cost and a faction reaction.
 */

export const LEVELS: readonly OwnershipLevel[] = ['private', 'mixed', 'state'];

export function startingOwnership(government: GovernmentType): Record<Sector, SectorOwnership> {
  const level = (l: OwnershipLevel): SectorOwnership => ({ level: l, since: -1 });
  if (government === 'authoritarian') {
    return { agriculture: level('private'), extraction: level('state'), industry: level('mixed') };
  }
  if (government === 'monarchy') {
    return {
      agriculture: level('private'),
      extraction: level('mixed'),
      industry: level('private'),
    };
  }
  return {
    agriculture: level('private'),
    extraction: level('private'),
    industry: level('private'),
  };
}

export function stateShareOf(nation: Nation, sector: Sector, content: Content): number {
  return content.balance.ownership.stateShare[nation.ownership[sector].level];
}

/** Weighted state share of the whole economy, 0..1. */
export function economyStateShare(nation: Nation, content: Content): number {
  const o = content.balance.ownership;
  let s = 0;
  for (const sec of SECTORS) s += o.sectorWeight[sec] * stateShareOf(nation, sec, content);
  return s;
}

/** Output multiplier from ownership (state ownership is less efficient). */
export function ownershipEfficiency(nation: Nation, content: Content): number {
  return 1 - content.balance.ownership.efficiencyLoss * economyStateShare(nation, content);
}

/** Extra yearly revenue from state-owned output. */
export function stateProfit(nation: Nation, output: number, content: Content): number {
  return output * economyStateShare(nation, content) * content.balance.ownership.stateProfit;
}

/** Military build-up multiplier: state industry requisitions in war, private industry resists. */
export function requisition(state: GameState, nation: Nation, content: Content): number {
  if (warsOf(state, nation.id).length === 0) return 1;
  const o = content.balance.ownership;
  return 1 + o.warControl * (stateShareOf(nation, 'industry', content) - 0.5);
}

/** Money for one step in `sector` (compensation going out, or sale cash coming in). */
export function stepPrice(nation: Nation, sector: Sector, content: Content): number {
  const o = content.balance.ownership;
  const step = o.stateShare.state - o.stateShare.mixed; // one step is half the sector
  return o.compensationYears * Math.max(1, nation.lastTick.revenue) * o.sectorWeight[sector] * step;
}

export function cannotSetOwnership(
  state: GameState,
  nation: Nation,
  sector: Sector,
  level: OwnershipLevel,
  content: Content,
): string | null {
  const o = content.balance.ownership;
  if (!SECTORS.includes(sector)) return `unknown sector ${String(sector)}`;
  if (!LEVELS.includes(level)) return `unknown ownership ${String(level)}`;
  const cur = nation.ownership[sector];
  const diff = LEVELS.indexOf(level) - LEVELS.indexOf(cur.level);
  if (diff === 0) return 'already so';
  if (Math.abs(diff) > 1) return 'only one step at a time';
  const dt = DAYS_PER_TICK[state.config.tickLength] / 365;
  if (cur.since >= 0 && state.tick - cur.since < Math.ceil(o.cooldownYears / dt)) {
    return 'this sector changed owners recently';
  }
  if (nation.resources.politicalCapital < o.politicalCapitalCost) {
    return `needs ${o.politicalCapitalCost} political capital`;
  }
  if (diff > 0 && nation.resources.treasury < stepPrice(nation, sector, content)) {
    return 'not enough money to compensate the owners';
  }
  return null;
}

function shift(nation: Nation, id: string, delta: number): void {
  const f = nation.factions.find((x) => x.id === id);
  if (f) f.approval = clamp01(f.approval + delta);
}

export function setOwnership(
  state: GameState,
  nation: Nation,
  sector: Sector,
  level: OwnershipLevel,
  content: Content,
): { ok: true } | { ok: false; reason: string } {
  const reason = cannotSetOwnership(state, nation, sector, level, content);
  if (reason) return { ok: false, reason };
  const o = content.balance.ownership;
  const up = LEVELS.indexOf(level) > LEVELS.indexOf(nation.ownership[sector].level);
  const price = stepPrice(nation, sector, content);
  nation.resources.politicalCapital -= o.politicalCapitalCost;
  if (up) {
    nation.resources.treasury -= price;
    shift(nation, 'business', -o.nationaliseBusinessHit);
    shift(nation, 'workers', o.nationaliseWorkersGain);
  } else {
    nation.resources.treasury += price * o.saleShare;
    shift(nation, 'workers', -o.privatiseWorkersHit);
    shift(nation, 'business', o.privatiseBusinessGain);
  }
  nation.ownership[sector] = { level, since: state.tick };
  return { ok: true };
}
