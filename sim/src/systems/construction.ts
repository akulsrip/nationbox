import type { Content } from '../content/types';
import { DAYS_PER_TICK } from '../core/calendar';
import type { BuildingKind, GameState, Nation } from '../state/types';
import { BUILDINGS } from '../state/types';
import { paid } from './cash';
import { factoryFactor } from './resources';

/**
 * PLACEHOLDER construction (data/balance.json "resources.construction"). Each province holds
 * levels of three buildings: farms (more food and timber there), mines (more ore, fuel, uranium
 * and rare metals there) and factories (more manufactured goods, weighted by the province's
 * population). A level is paid from the treasury up front, then takes days to build (a project in
 * the nation's queue, at most one per province and a few at once, more with civilian industry,
 * a little faster with infrastructure spending); upkeep starts when it is done. This is how
 * nations specialise.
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
  if (nation.construction.some((p) => p.province === province)) {
    return 'something is already being built there';
  }
  if (nation.construction.length >= buildSlots(nation, content)) {
    return 'all construction slots are busy';
  }
  const cost = buildCost(state, nation, province, kind, content);
  if (nation.resources.treasury < cost) return 'not enough money';
  return null;
}

/** How many projects the nation can run at once. */
export function buildSlots(nation: Nation, content: Content): number {
  const c = content.balance.resources.construction;
  return 1 + Math.floor(nation.resources.industry.civilian / c.slotPerIndustry);
}

/** Days of work a level of `kind` takes in a province, before any speed-up. */
export function buildDays(
  state: GameState,
  province: number,
  kind: BuildingKind,
  content: Content,
): number {
  const c = content.balance.resources.construction;
  const level = state.provinceState[province]?.build[kind] ?? 0;
  // Time depends on the level being built, not the kind: lowest ~a month, middle ~half a year,
  // top ~a year. Other maxLevel values interpolate along the same three points.
  const f = c.maxLevel > 1 ? Math.min(1, level / (c.maxLevel - 1)) : 0;
  const { first, middle, last } = c.buildDays;
  const days =
    f <= 0.5 ? first + (middle - first) * (f / 0.5) : middle + (last - middle) * ((f - 0.5) / 0.5);
  return Math.round(days);
}

/** Work speed: infrastructure spending speeds building up to a limit. */
export function buildSpeed(nation: Nation, content: Content): number {
  const c = content.balance.resources.construction;
  return 1 + c.infraSpeedMax * Math.min(1, nation.policy.budget.infrastructure / c.infraSpeedFull);
}

/** Yearly gain (money at world prices) of one more level of `kind` in a province, and the shortage it eases. */
function buildGain(
  state: GameState,
  nation: Nation,
  province: number,
  kind: BuildingKind,
  content: Content,
): { gain: number; need: number } | null {
  const x = content.balance.resources;
  const c = x.construction;
  const map = state.map.provinces[province];
  const ps = state.provinceState[province];
  if (!map || !ps) return null;
  const price = state.market.price;
  const sat = nation.lastTick.resources.satisfaction;
  let gain = 0;
  let need = 0;
  if (kind === 'farm') {
    gain =
      (map.resources.food * ps.health.food * price.food +
        map.resources.timber * ps.health.timber * price.timber) *
      c.farmBonus;
    need = 1 - sat.food;
  } else if (kind === 'mine') {
    for (const r of ['ore', 'fuel', 'uranium', 'rareMetals'] as const) {
      const out = Math.min(
        ps.reserves[r],
        (map.resources[r] + ps.found[r]) * x.depletionRatePerYear,
      );
      gain += out * price[r] * c.mineBonus;
      need = Math.max(need, out > 0 ? 1 - sat[r] : 0);
    }
  } else {
    const popTotal = nation.provinces.reduce(
      (a, id) => a + (state.map.provinces[id]?.population ?? 0),
      0,
    );
    const baseGoods =
      nation.lastTick.resources.goodsProduction / factoryFactor(state, nation, content);
    const share = popTotal > 0 ? (map.population / popTotal) * nation.provinces.length : 0;
    gain = baseGoods * c.factoryBonus * share * price.goods;
    need = 1 - sat.goods;
  }
  return { gain, need };
}

/**
 * Expected yearly gain (money at world prices) of one more level of `kind` in a province, as a
 * share of its cost, and how much of a shortage it would ease (0..1). Used by the AI and the map
 * tint; null when the building cannot be built there at all (top level, no yield).
 */
export function buildReturn(
  state: GameState,
  nation: Nation,
  province: number,
  kind: BuildingKind,
  content: Content,
): { roi: number; need: number } | null {
  const g = buildGain(state, nation, province, kind, content);
  if (!g) return null;
  return { roi: g.gain / buildCost(state, nation, province, kind, content), need: g.need };
}

/** Everything the player should see before building: price, time, upkeep, return and payback. */
export interface BuildQuote {
  cost: number;
  /** Days until it is done, with the nation's current build speed. */
  days: number;
  /** Extra upkeep per year once built. */
  upkeep: number;
  /** Extra output per year, valued at world prices (exports earned or imports avoided). */
  gain: number;
  /** gain minus upkeep. */
  net: number;
  /** Years until the net return repays the price, or null when it never does. */
  payback: number | null;
}

export function buildQuote(
  state: GameState,
  nation: Nation,
  province: number,
  kind: BuildingKind,
  content: Content,
): BuildQuote | null {
  const g = buildGain(state, nation, province, kind, content);
  if (!g) return null;
  const c = content.balance.resources.construction;
  const level = state.provinceState[province]?.build[kind] ?? 0;
  const cost = buildCost(state, nation, province, kind, content);
  const upkeep =
    c.costYears[kind] *
    (level + 1) *
    c.upkeepShare *
    Math.max(MIN_REVENUE, nation.lastTick.revenue);
  const net = g.gain - upkeep;
  return {
    cost,
    days: Math.round(buildDays(state, province, kind, content) / buildSpeed(nation, content)),
    upkeep,
    gain: g.gain,
    net,
    payback: net > 1e-9 ? cost / net : null,
  };
}

/** Pay for a level and put it in the queue. */
export function build(
  state: GameState,
  nation: Nation,
  province: number,
  kind: BuildingKind,
  content: Content,
): { ok: true } | { ok: false; reason: string } {
  const reason = cannotBuild(state, nation, province, kind, content);
  if (reason) return { ok: false, reason };
  const cost = buildCost(state, nation, province, kind, content);
  nation.resources.treasury -= cost;
  paid(nation, 'construction', cost);
  nation.construction.push({
    province,
    kind,
    progress: 0,
    total: buildDays(state, province, kind, content),
    paid: cost,
  });
  return { ok: true };
}

/** Stop the project in a province and take back part of the price. */
export function cancelBuild(
  nation: Nation,
  province: number,
  content: Content,
): { ok: true } | { ok: false; reason: string } {
  const i = nation.construction.findIndex((p) => p.province === province);
  if (i < 0) return { ok: false, reason: 'nothing is being built there' };
  const project = nation.construction[i] as Nation['construction'][number];
  nation.resources.treasury += project.paid * content.balance.resources.construction.cancelRefund;
  nation.construction.splice(i, 1);
  return { ok: true };
}

/**
 * Advance the queue: projects pause while their province is occupied or held by rebels, vanish if
 * the province is lost, and add their level when done.
 */
export function updateConstruction(state: GameState, nation: Nation, content: Content): void {
  if (nation.construction.length === 0) return;
  const days = DAYS_PER_TICK[state.config.tickLength] * buildSpeed(nation, content);
  nation.construction = nation.construction.filter((p) => {
    const ps = state.provinceState[p.province];
    if (!ps || !nation.provinces.includes(p.province)) return false;
    if (ps.occupier && ps.occupier !== nation.id) return true;
    if (ps.rebels >= content.balance.rebels.holdAt) return true;
    p.progress += days;
    if (p.progress >= p.total) {
      ps.build[p.kind] += 1;
      return false;
    }
    return true;
  });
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
