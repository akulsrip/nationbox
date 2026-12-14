import { clamp01 } from '../core/math';
import type { Content } from '../content/types';
import type { GameState, Nation, ProvinceState, Stockpile, TradedResource } from '../state/types';
import { RESOURCE_IDS } from '../worldgen/types';
import { TRADED } from '../state/types';
import type { ResourceAmounts, WorldMap } from '../worldgen/types';
import { yearsPerTick } from './economy';
import { techMultiplier } from './research';

type Finite = 'ore' | 'fuel' | 'uranium' | 'rareMetals';
const FINITE: readonly Finite[] = ['ore', 'fuel', 'uranium', 'rareMetals'];

/** An empty store: the six raw resources and manufactured goods. */
export const emptyStock = (): Stockpile => ({ ...emptyAmounts(), goods: 0 });

/** Raw resources with a world calibration (see calibrateResources). */
const CALIBRATED = ['food', 'timber', 'ore', 'fuel', 'uranium', 'rareMetals'] as const;

/** Annual production of a traded good or resource at the last tick. */
export function productionOf(nation: Nation, r: TradedResource): number {
  const last = nation.lastTick.resources;
  return r === 'goods' ? last.goodsProduction : last.production[r];
}

/** Techs of one branch that the nation knows. */
function techsIn(nation: Nation, content: Content, branch: string): number {
  let n = 0;
  for (const id of nation.research.techs) {
    if (content.techs.find((t) => t.id === id)?.branch === branch) n += 1;
  }
  return n;
}

/** Yield multipliers from buildings in a province (see systems/construction.ts). */
export function buildingFactors(
  ps: ProvinceState,
  content: Content,
): { farm: number; mine: number } {
  const c = content.balance.resources.construction;
  return { farm: 1 + c.farmBonus * ps.build.farm, mine: 1 + c.mineBonus * ps.build.mine };
}

/** Goods multiplier from factories: levels weighted by each province's population share. */
export function factoryFactor(state: GameState, nation: Nation, content: Content): number {
  const c = content.balance.resources.construction;
  let total = 0;
  let weighted = 0;
  for (const id of nation.provinces) {
    const pop = state.map.provinces[id]?.population ?? 0;
    total += pop;
    weighted += pop * (state.provinceState[id]?.build.factory ?? 0);
  }
  return 1 + c.factoryBonus * (total > 0 ? (weighted / total) * nation.provinces.length : 0);
}

export const emptyAmounts = (): ResourceAmounts => ({
  food: 0,
  timber: 0,
  ore: 0,
  fuel: 0,
  uranium: 0,
  rareMetals: 0,
});

/** Fresh dynamic state for a generated map: healthy land and full reserves. */
export function initialProvinceState(map: WorldMap): ProvinceState[] {
  return map.provinces.map((p) => ({
    health: { food: 1, timber: 1 },
    unrest: 0,
    reserves: {
      ore: p.resources.ore,
      fuel: p.resources.fuel,
      uranium: p.resources.uranium,
      rareMetals: p.resources.rareMetals,
    },
    found: { ore: 0, fuel: 0, uranium: 0, rareMetals: 0 },
    occupier: null,
    entrench: 0,
    resistance: 0,
    build: { farm: 0, mine: 0, factory: 0 },
    devastation: 0,
    rebels: 0,
    rebelYears: 0,
    progress: 0,
  }));
}

/**
 * What a nation's provinces could yield per year at full effort: renewables scale with land
 * health, finite resources with a fixed share of what the deposit started with, limited by
 * what is left.
 */
export function potentialOutput(
  state: Pick<GameState, 'map' | 'provinceState' | 'tick' | 'config'>,
  nation: Nation,
  content: Content,
  built = true,
): ResourceAmounts {
  const rate = content.balance.resources.depletionRatePerYear;
  // Farming and forestry techs (systems/research.ts) raise renewable yields.
  const foodFactor = techMultiplier(nation, 'foodYield', content);
  const timberFactor = techMultiplier(nation, 'timberYield', content);
  const total = emptyAmounts();
  for (const id of nation.provinces) {
    const map = state.map.provinces[id];
    const ps = state.provinceState[id];
    if (!map || !ps) throw new Error(`Province ${id} missing`);
    if (ps.occupier && ps.occupier !== nation.id) continue; // held by an enemy: yields nothing
    if (ps.rebels >= 0.5) continue; // held by rebels: yields nothing
    const b = built ? buildingFactors(ps, content) : { farm: 1, mine: 1 };
    const alive = 1 - ps.devastation;
    total.food += map.resources.food * ps.health.food * foodFactor * b.farm * alive;
    total.timber += map.resources.timber * ps.health.timber * timberFactor * b.farm * alive;
    for (const r of FINITE)
      total[r] +=
        Math.min(ps.reserves[r], (map.resources[r] + ps.found[r]) * rate * b.mine) * alive;
  }
  return total;
}

/** Extraction capacity needed to work every resource at full potential. */
export function capacityNeeded(
  potential: ResourceAmounts,
  content: Content,
  nation?: Nation,
): number {
  // Extraction techs (mining, drilling) make the finite resources cheaper to work; farmland and
  // forests are unaffected.
  const efficiency = nation ? techMultiplier(nation, 'extractionEfficiency', content) : 1;
  let need = 0;
  for (const r of RESOURCE_IDS) {
    const cost = potential[r] * content.balance.resources.capacityPerUnit[r];
    need += FINITE.includes(r as (typeof FINITE)[number]) ? cost / efficiency : cost;
  }
  return need;
}

/**
 * Annual demand for everything nations consume: food, timber, ore and fuel as before, goods
 * (people, more with each tech), rare metals (industry, per tech) and uranium (power, per industry tech).
 */
export function annualDemand(nation: Nation, content: Content): Record<TradedResource, number> {
  const x = content.balance.resources;
  const a = x.advanced;
  const civ = nation.resources.industry.civilian;
  const mil = nation.resources.industry.military;
  // Demand follows the civilian and military tech base; air, naval and nuclear techs add none.
  const techs =
    nation.research.techs.length -
    techsIn(nation, content, 'air') -
    techsIn(nation, content, 'naval') -
    techsIn(nation, content, 'nuclear');
  return {
    goods: nation.population * a.goodsDemandPerMillion * (1 + a.goodsDemandPerTech * techs),
    rareMetals: (civ + mil) * a.rarePerIndustryTech * techs,
    uranium: civ * a.uraniumPerIndustryTech * techsIn(nation, content, 'industry'),
    food: nation.population * x.foodPerMillion,
    timber:
      civ * x.civilianUse.timber * Math.max(x.era.timberFloor, 1 - x.era.timberPerTech * techs),
    ore: (civ * x.civilianUse.ore + mil * x.militaryUse.ore) * (1 + x.era.orePerTech * techs),
    fuel:
      (civ * x.civilianUse.fuel + mil * x.militaryUse.fuel) *
      (1 + x.era.fuelPerIndustryTech * techsIn(nation, content, 'industry')),
  };
}

/**
 * PLACEHOLDER resource economy for one nation and one tick, in two halves with the world market
 * in between (see systems/market.ts). Mutate `nation` and its entries in state.provinceState
 * (the caller owns a clone).
 *
 * produceResources:
 *  1. Potential output of the provinces, and coverage = extraction capacity / capacity needed.
 *  2. Production = potential x coverage. Finite reserves shrink by what is taken; renewable land
 *     regrows, but is degraded while coverage stays above the sustainable level.
 *  3. Stockpile spoils a little and gains production.
 * consumeResources:
 *  4. Consumption (people eat, industry uses timber/ore/fuel) draws on the stockpile.
 *     Satisfaction = share of demand met.
 *  5. Shortages scale civilian output and military growth through input factors.
 */
export function produceResources(state: GameState, nation: Nation, content: Content): void {
  const x = content.balance.resources;
  const dt = yearsPerTick(state);

  // Buildings raise yields without needing more extraction capacity.
  const potential = potentialOutput(state, nation, content);
  const need = capacityNeeded(potentialOutput(state, nation, content, false), content, nation);
  const coverage = need > 0 ? clamp01(nation.extraction / need) : 1;

  const production = emptyAmounts();
  let healthSum = 0;
  for (const id of nation.provinces) {
    const map = state.map.provinces[id];
    const ps = state.provinceState[id] as ProvinceState;
    if (!map) continue;
    if (ps.occupier && ps.occupier !== nation.id) continue;
    if (ps.rebels >= 0.5) continue;
    const mineFactor = buildingFactors(ps, content).mine;
    for (const r of FINITE) {
      const take =
        Math.min(
          ps.reserves[r],
          (map.resources[r] + ps.found[r]) * x.depletionRatePerYear * mineFactor,
        ) *
        coverage *
        dt;
      ps.reserves[r] = Math.max(0, ps.reserves[r] - take);
    }
    for (const r of ['food', 'timber'] as const) {
      const over = Math.max(0, coverage - x.sustainableCoverage);
      const h =
        ps.health[r] + (x.regrowthPerYear * (1 - ps.health[r]) - x.overharvestPerYear * over) * dt;
      ps.health[r] = Math.min(1, Math.max(x.minHealth, h));
      healthSum += ps.health[r];
    }
  }
  for (const r of RESOURCE_IDS) {
    production[r] = potential[r] * coverage;
    nation.stockpile[r] =
      nation.stockpile[r] * (1 - x.stockDecayPerYear[r] * dt) + production[r] * dt;
  }
  // Manufactured goods: civilian industry, held back by input shortages, boosted by factories.
  const goodsMade =
    nation.resources.industry.civilian *
    x.advanced.goodsPerCivilian *
    techMultiplier(nation, 'civilianOutput', content) *
    nation.lastTick.resources.civilianFactor *
    factoryFactor(state, nation, content);
  nation.stockpile.goods =
    nation.stockpile.goods * (1 - x.stockDecayPerYear.goods * dt) + goodsMade * dt;

  const provinceCount = Math.max(1, nation.provinces.length * 2);
  const last = nation.lastTick.resources;
  last.coverage = coverage;
  last.production = production;
  last.goodsProduction = goodsMade;
  last.health = healthSum / provinceCount;
}

export function consumeResources(state: GameState, nation: Nation, content: Content): void {
  const x = content.balance.resources;
  const dt = yearsPerTick(state);
  const demand = annualDemand(nation, content);
  const satisfaction: Record<TradedResource, number> = {
    food: 1,
    timber: 1,
    ore: 1,
    fuel: 1,
    goods: 1,
    uranium: 1,
    rareMetals: 1,
  };
  for (const r of TRADED) {
    const stock = nation.stockpile[r];
    const wanted = demand[r] * dt;
    // A nation that could build the bomb keeps a small uranium reserve out of reach of power use.
    const reserve =
      r === 'uranium' && nation.research.techs.includes('nuclear_fission')
        ? content.balance.nuclear.uraniumReserve
        : 0;
    const used = Math.min(Math.max(0, stock - reserve), wanted);
    satisfaction[r] = wanted > 0 ? used / wanted : 1;
    nation.stockpile[r] = stock - used;
  }

  // Shortages hurt industry, but never below a floor.
  const mean = (...v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
  const last = nation.lastTick.resources;
  last.satisfaction = satisfaction;
  last.civilianFactor =
    (x.minInputFactor +
      (1 - x.minInputFactor) * mean(satisfaction.timber, satisfaction.ore, satisfaction.fuel)) *
    (1 - nation.bombed) *
    (1 - x.advanced.uraniumCivilianPenalty * (1 - satisfaction.uranium));
  last.militaryFactor =
    (x.minInputFactor + (1 - x.minInputFactor) * mean(satisfaction.ore, satisfaction.fuel)) *
    (1 - nation.bombed) *
    (1 - x.advanced.rareMilitaryPenalty * (1 - satisfaction.rareMetals));
}

/** Both halves back to back, for a nation with no market in between (used by tests). */
export function updateResources(state: GameState, nation: Nation, content: Content): void {
  produceResources(state, nation, content);
  consumeResources(state, nation, content);
}

/**
 * PLACEHOLDER world balance: scale every province's yield or reserves of each resource by one
 * world-wide factor so that, at the start, the world could supply `calibration[r]` times what
 * its nations demand (food, timber, ore, fuel, uranium, rare metals). Shortages are then local
 * (some nations rich, some poor) instead of global. Returns a new
 * map; the input is not modified.
 */
export function calibrateResources(
  map: WorldMap,
  nations: readonly Nation[],
  content: Content,
): WorldMap {
  const x = content.balance.resources;
  const rate = x.depletionRatePerYear;
  const demand = { food: 0, timber: 0, ore: 0, fuel: 0, uranium: 0, rareMetals: 0 };
  for (const n of nations) {
    const d = annualDemand(n, content);
    for (const r of CALIBRATED) demand[r] += d[r];
  }
  const factor = { food: 1, timber: 1, ore: 1, fuel: 1, uranium: 1, rareMetals: 1 };
  for (const r of CALIBRATED) {
    const renewable = r === 'food' || r === 'timber';
    let potential = 0;
    for (const n of nations) {
      for (const id of n.provinces) {
        const v = (map.provinces[id] as WorldMap['provinces'][number]).resources[r];
        potential += renewable
          ? v * techMultiplier(n, r === 'food' ? 'foodYield' : 'timberYield', content)
          : v * rate;
      }
    }
    if (potential > 0) factor[r] = (x.calibration[r] * demand[r]) / potential;
  }
  return {
    ...map,
    provinces: map.provinces.map((p) => ({
      ...p,
      resources: {
        ...p.resources,
        food: p.resources.food * factor.food,
        timber: p.resources.timber * factor.timber,
        ore: p.resources.ore * factor.ore,
        fuel: p.resources.fuel * factor.fuel,
        uranium: p.resources.uranium * factor.uranium,
        rareMetals: p.resources.rareMetals * factor.rareMetals,
      },
    })),
  };
}

/** Starting stockpile (some months of demand) and extraction capacity for a new nation. */
export function initialNationResources(
  state: Pick<GameState, 'map' | 'provinceState' | 'tick' | 'config'>,
  nation: Nation,
  content: Content,
  startingCoverage: number,
): { stockpile: Stockpile; extraction: number } {
  const x = content.balance.resources;
  const demand = annualDemand(nation, content);
  const stockpile = emptyStock();
  for (const r of TRADED) {
    stockpile[r] = demand[r] * x.startingStockYears;
  }
  const need = capacityNeeded(potentialOutput(state, nation, content, false), content, nation);
  return { stockpile, extraction: need * startingCoverage };
}
