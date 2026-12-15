import { repressionUnrest } from './regime';
import { approach, clamp, clamp01 } from '../core/math';
import type { Content } from '../content/types';
import type { GameState, Nation } from '../state/types';
import { yearsPerTick } from './economy';
import { provinceLiving } from './population';
import { secretPolice } from './intel';
import { skillBalance } from './ministers';

function nationPopulation(state: GameState, nation: Nation): number {
  let total = 0;
  for (const id of nation.provinces) total += state.map.provinces[id]?.population ?? 0;
  return total;
}

/** Share (0..1) of the nation's province population whose culture differs from the nation's own. */
export function minorityShare(state: GameState, nation: Nation): number {
  let minority = 0;
  let total = 0;
  for (const id of nation.provinces) {
    const p = state.map.provinces[id];
    if (!p) continue;
    total += p.population;
    if (p.culture !== nation.culture) minority += p.population;
  }
  return total > 0 ? minority / total : 0;
}

/**
 * Cultures that a nation related to `nation` (touching or joined by a sea route) holds in at
 * least one province. A minority sharing a culture with such a neighbour has kin across the border.
 */
export function kinCultures(state: GameState, nation: Nation): Set<number> {
  const cultures = new Set<number>();
  for (const rel of state.relations) {
    if (rel.a !== nation.id && rel.b !== nation.id) continue;
    const other = state.nations.find((n) => n.id === (rel.a === nation.id ? rel.b : rel.a));
    if (!other) continue;
    for (const id of other.provinces) {
      const p = state.map.provinces[id];
      if (p) cultures.add(p.culture);
    }
  }
  return cultures;
}

/**
 * PLACEHOLDER separatism. Each province whose culture differs from its owner's drifts toward an
 * unrest target (see data/balance.json "cultures"); other provinces drift toward 0. The nation's
 * lastTick.unrest is the population-weighted mean of the real values.
 */
export function updateUnrest(state: GameState, nation: Nation, content: Content): void {
  const c = content.balance.cultures;
  const dt = yearsPerTick(state);
  const kin = kinCultures(state, nation);
  const instability = 1 - nation.resources.stability;
  let weighted = 0;
  let total = 0;
  for (const id of nation.provinces) {
    const p = state.map.provinces[id];
    const ps = state.provinceState[id];
    if (!p || !ps) continue;
    const target =
      p.culture === nation.culture
        ? 0
        : clamp01(
            c.unrestBase +
              (kin.has(p.culture) ? c.unrestPerKin : 0) +
              c.unrestPerInstability * instability +
              content.balance.population.unrestPerPoverty *
                Math.max(0, 0.5 - provinceLiving(state, nation, id)),
          );
    ps.unrest = approach(ps.unrest, target, c.unrestAdjustRate * dt);
    weighted += ps.unrest * p.population;
    total += p.population;
  }
  // Heavy repression builds hidden dissent everywhere; the suppression it buys hides it again.
  nation.lastTick.unrest = (total > 0 ? weighted / total : 0) + repressionUnrest(nation, content);
}

/** The part of the unrest the government cannot hide: what stability and factions feel. */
export function visibleUnrest(nation: Nation, content: Content): number {
  const suppression = clamp(
    content.governments[nation.government].unrestSuppression +
      nation.lawEffects.unrestSuppression +
      secretPolice(nation, content),
    0,
    0.9,
  );
  return nation.lastTick.unrest * (1 - suppression);
}

/**
 * Share (0..1) of `holder`'s population living in provinces of the `claimant`'s own culture.
 * Those provinces are the claimant's claims on the holder (none when the two share a culture).
 */
export function claimedShare(state: GameState, claimant: Nation, holder: Nation): number {
  if (claimant.culture === holder.culture) return 0;
  let claimed = 0;
  for (const id of holder.provinces) {
    const p = state.map.provinces[id];
    if (p && p.culture === claimant.culture) claimed += p.population;
  }
  const total = nationPopulation(state, holder);
  return total > 0 ? claimed / total : 0;
}

/** Combined claim pressure between two nations: each side's claims on the other, summed. */
export function claimPressure(state: GameState, a: Nation, b: Nation): number {
  return claimedShare(state, a, b) + claimedShare(state, b, a);
}

/** Highest tension at which a trade deal is accepted: same-culture nations accept more tension. */
export function dealMaxTension(
  a: Nation,
  b: Nation,
  content: Content,
  grudge?: { a: number; b: number },
): number {
  const base = content.balance.market.dealMaxTension;
  const culture = a.culture === b.culture ? content.balance.cultures.dealTensionBonus : 0;
  const foreign =
    content.balance.ministers.foreignDealTension *
    ((skillBalance(a, 'foreign') + skillBalance(b, 'foreign')) / 2);
  const old = grudge
    ? content.balance.backstory.dealTensionPenaltyPerGrudge * (grudge.a + grudge.b)
    : 0;
  return base + culture + foreign - old;
}
