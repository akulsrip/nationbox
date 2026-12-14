import type { Content } from '../content/types';
import type { BuildingKind, GameState, Nation } from '../state/types';
import { BUILDINGS } from '../state/types';

/**
 * PLACEHOLDER construction (data/balance.json "resources.construction"). Each province holds
 * levels of three buildings: farms (more food and timber there), mines (more ore, fuel, uranium
 * and rare metals there) and factories (more manufactured goods, weighted by the province's
 * population). A level is bought from the treasury at once, costs yearly upkeep, and needs no
 * extra extraction capacity. This is how nations specialise.
 */

/** Revenue floor so a poor nation can still afford a first level. */
const MIN_REVENUE = 1;

/** Price of the next level of `kind` in a province of `nation`. */
export function buildCost(
  state: GameState,
  nation: Nation,
  province: number,
  kind: BuildingKind,
  content: Content,
): number {
  const c = content.balance.resources.construction;
  const level = state.provinceState[province]?.build[kind] ?? 0;
  return c.costYears[kind] * (level + 1) * Math.max(MIN_REVENUE, nation.lastTick.revenue);
}

/** Why `nation` cannot raise a level of `kind` in `province`, or null when it can. */
export function cannotBuild(
  state: GameState,
  nation: Nation,
  province: number,
  kind: BuildingKind,
  content: Content,
): string | null {
  if (!BUILDINGS.includes(kind)) return `unknown building ${String(kind)}`;
  if (!nation.provinces.includes(province)) return `province ${province} is not yours`;
  const ps = state.provinceState[province];
  if (!ps) return `unknown province ${province}`;
  if (ps.occupier && ps.occupier !== nation.id) return 'the province is occupied';
  if (ps.rebels >= content.balance.rebels.holdAt) return 'rebels hold the province';
  if (ps.build[kind] >= content.balance.resources.construction.maxLevel) {
    return `${kind} is already at its top level`;
  }
  const cost = buildCost(state, nation, province, kind, content);
  if (nation.resources.treasury < cost) return 'not enough money';
  return null;
}

/** Pay for and raise one level. */
export function build(
  state: GameState,
  nation: Nation,
  province: number,
  kind: BuildingKind,
  content: Content,
): { ok: true } | { ok: false; reason: string } {
  const reason = cannotBuild(state, nation, province, kind, content);
  if (reason) return { ok: false, reason };
  nation.resources.treasury -= buildCost(state, nation, province, kind, content);
  (state.provinceState[province] as GameState['provinceState'][number]).build[kind] += 1;
  return { ok: true };
}

/** Yearly upkeep of every building the nation holds. */
export function buildingUpkeep(state: GameState, nation: Nation, content: Content): number {
  const c = content.balance.resources.construction;
  let total = 0;
  for (const id of nation.provinces) {
    const ps = state.provinceState[id];
    if (!ps) continue;
    for (const kind of BUILDINGS) {
      for (let level = 1; level <= ps.build[kind]; level++) {
        total += c.costYears[kind] * level;
      }
    }
  }
  return total * c.upkeepShare * Math.max(MIN_REVENUE, nation.lastTick.revenue);
}
