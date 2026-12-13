import { parseDate } from '../core/calendar';
import type { TickLength } from '../core/calendar';
import { Rng } from '../core/rng';
import { clamp } from '../core/math';
import type { Content, GovernmentType } from '../content/types';
import { generateCabinet } from '../systems/ministers';
import { emptyTrade, initialMarket, proximity } from '../systems/market';
import {
  calibrateResources,
  emptyAmounts,
  initialNationResources,
  initialProvinceState,
} from '../systems/resources';
import {
  assignNations,
  generateName,
  generateWorld,
  nationSeaRoutes,
  soundSetById,
  worldgenParams,
} from '../worldgen';
import type { Province, WorldMap } from '../worldgen';
import { SCHEMA_VERSION } from './types';
import type { BudgetShares, GameState, Nation, Relation } from './types';

export interface WorldOptions {
  seed: number;
  /** Default 6 (data/worldgen.json). */
  nations?: number;
  /** Target province count. Default: about 12.5 per nation (75 for 6 nations). */
  provinces?: number;
  tickLength?: TickLength;
  /** YYYY-MM-DD. Default 1946-01-01 (placeholder; start year is still open in the brief). */
  startDate?: string;
  /**
   * An already generated map for this seed and province count, to skip regeneration (e.g. in tests).
   * The caller is responsible for it matching `seed`.
   */
  map?: WorldMap;
}

export const DEFAULT_START_DATE = '1946-01-01';

/** Provinces to generate for a nation count, unless given explicitly. */
export function defaultProvinceCount(nations: number): number {
  return Math.round(nations * worldgenParams.defaults.provincesPerNation);
}

/**
 * Generate a province map (or use the given one), split it into nations, and give each nation
 * placeholder starting values derived from its provinces. Deterministic in `seed`.
 */
export function createWorld(options: WorldOptions, content: Content): GameState {
  const nationCount = options.nations ?? worldgenParams.defaults.nations;
  if (!Number.isInteger(nationCount) || nationCount < 2) {
    throw new Error('A world needs at least 2 nations');
  }
  const baseMap =
    options.map ??
    generateWorld({
      seed: options.seed,
      provinces: options.provinces ?? defaultProvinceCount(nationCount),
    }).map;
  const layout = assignNations(baseMap, nationCount);

  const rng = Rng.fromSeed('world', options.seed);
  const e = content.balance.economy;
  const startDate = parseDate(options.startDate ?? DEFAULT_START_DATE);

  const nameRng = Rng.fromSeed('names', options.seed, 'nations');
  const usedNames = new Set<string>();
  const nationNames = layout.nations.map((seed) => {
    const culture = baseMap.cultures[(baseMap.provinces[seed.capital] as Province).culture];
    return generateName(
      soundSetById((culture as { soundSet: string }).soundSet),
      nameRng,
      'country',
      usedNames,
      worldgenParams.cultures.nameAttempts,
    );
  });
  const titleRng = Rng.fromSeed('titles', options.seed);
  const govRng = Rng.fromSeed('government', options.seed);
  const cabinetRng = Rng.fromSeed('ministers', options.seed);
  const nations: Nation[] = layout.nations.map((seed, i) => {
    const id = `n${String(i + 1).padStart(3, '0')}`;
    const owned = seed.provinces.map((p) => baseMap.provinces[p] as Province);
    const population = owned.reduce((a, p) => a + p.population, 0);
    // The main stream keeps its old draws; monarchy is decided separately among the non-democracies.
    let government: GovernmentType = rng.chance(0.5) ? 'democracy' : 'authoritarian';
    if (government === 'authoritarian' && govRng.chance(0.4)) government = 'monarchy';
    const taxRate = clamp(rng.range(0.2, 0.35), e.minTaxRate, e.maxTaxRate);
    const civilian = population * e.civilianCapPerMillionPeople * rng.range(0.5, 0.8);
    const military = civilian * rng.range(0.03, 0.12);
    const revenue = civilian * e.outputPerCivilianIndustry * taxRate;
    const budget = randomBudget(rng);

    return {
      id,
      name: nationNames[i] as string,
      culture: (baseMap.provinces[seed.capital] as Province).culture,
      government,
      titlePreset: pickPreset(government, titleRng, content),
      aiControlled: true,
      population,
      provinces: [...seed.provinces],
      capital: seed.capital,
      resources: {
        treasury: revenue * rng.range(0.2, 0.5),
        industry: { civilian, military },
        manpower: population * e.conscriptableShare * 0.8,
        politicalCapital: rng.range(20, 40),
        stability: rng.range(0.5, 0.7),
        warSupport: rng.range(0.2, 0.4),
      },
      stockpile: emptyAmounts(),
      extraction: 0,
      policy: { taxRate, budget },
      cabinet: generateCabinet(
        baseMap,
        (baseMap.provinces[seed.capital] as Province).culture,
        content.factions.map((f) => f.id),
        cabinetRng,
      ),
      factions: content.factions.map((def) => ({
        id: def.id,
        approval: rng.range(0.4, 0.6),
        power: def.basePower,
      })),
      traits: { aggressive: rng.next(), cautious: rng.next() },
      recentDecisions: [],
      lastTick: {
        output: civilian * e.outputPerCivilianIndustry,
        revenue,
        upkeep: military * e.militaryUpkeep,
        spending: 0,
        welfareEffect: 0.5,
        maxTension: content.balance.interactions.tensionMean,
        unrest: 0,
        resources: {
          coverage: 1,
          production: emptyAmounts(),
          satisfaction: { food: 1, timber: 1, ore: 1, fuel: 1 },
          civilianFactor: 1,
          militaryFactor: 1,
          health: 1,
        },
        trade: emptyTrade(),
      },
    };
  });
  normalisePower(nations);
  // Scale the map's resources so world supply matches world demand (see calibrateResources).
  const map = calibrateResources(baseMap, nations, content);
  const provinceState = initialProvinceState(map);
  // Starting stockpile and extraction capacity follow from what each nation's land can yield.
  const [lo, hi] = content.balance.resources.startingCoverage;
  for (const nation of nations) {
    const start = initialNationResources(
      {
        map,
        provinceState,
        tick: 0,
        config: { tickLength: options.tickLength ?? 'day', startDate },
      },
      nation,
      content,
      rng.range(lo, hi),
    );
    nation.stockpile = start.stockpile;
    nation.extraction = start.extraction;
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    seed: options.seed,
    rng: rng.state(),
    config: { tickLength: options.tickLength ?? 'day', startDate },
    tick: 0,
    date: startDate,
    map,
    provinceState,
    market: initialMarket(content),
    nations,
    relations: relationsFromMap(map, layout.owner, nations, rng, content),
  };
}

/**
 * One relation per pair of nations that touch by land or strait, plus one per pair of
 * non-touching nations with a water route between their coastal provinces (sea routes). Start tension is random, and lower for distant pairs.
 */
function relationsFromMap(
  map: WorldMap,
  owner: readonly number[],
  nations: readonly Nation[],
  rng: Rng,
  content: Content,
): Relation[] {
  const pairs = new Map<number, { border: number; seaLinks: number; distance: number }>();
  const key = (a: number, b: number): number => Math.min(a, b) * 1000 + Math.max(a, b);
  const entry = (a: number, b: number): { border: number; seaLinks: number; distance: number } => {
    const k = key(a, b);
    let v = pairs.get(k);
    if (!v) {
      v = { border: 0, seaLinks: 0, distance: Infinity };
      pairs.set(k, v);
    }
    return v;
  };
  for (const p of map.provinces) {
    const a = owner[p.id] as number;
    for (const n of p.neighbours) {
      const b = owner[n.id] as number;
      if (a < b) entry(a, b).border += n.border; // each land border is listed from both sides
    }
    for (const s of p.seaLinks) {
      const b = owner[s] as number;
      if (a < b) entry(a, b).seaLinks += 1;
    }
  }
  // Sea routes: the shortest real water route between the nations' coastal provinces, as a
  // fraction of the map width. Pairs with no water between them get no sea relation.
  for (const [k, route] of nationSeaRoutes(map.provinces, owner)) {
    const e = entry(Math.floor(k / 1000), k % 1000);
    e.distance = route.distance / map.width;
  }
  const far = content.balance.market.farDistance;
  return [...pairs.entries()]
    .filter(([, v]) => v.border > 0 || v.seaLinks > 0 || Number.isFinite(v.distance))
    .sort((x, y) => x[0] - y[0])
    .map(([k, v]) => {
      const touching = v.border > 0 || v.seaLinks > 0;
      const near = touching ? 1 : proximity(v.distance, far);
      return {
        a: (nations[Math.floor(k / 1000)] as Nation).id,
        b: (nations[k % 1000] as Nation).id,
        tension: clamp(rng.range(0.1, 0.5) * (0.4 + 0.6 * near), 0, 1),
        trade: 0,
        deal: false,
        embargo: null,
        border: v.border,
        seaLinks: v.seaLinks,
        // Distance only matters for pairs without a land border.
        distance: v.border > 0 || !Number.isFinite(v.distance) ? 0 : v.distance,
      };
    });
}

/** An AI nation's title preset: one that fits its government type, picked from its own stream. */
function pickPreset(government: GovernmentType, rng: Rng, content: Content): string {
  const fitting = content.titles.filter((p) => p.government === government);
  const pool = fitting.length > 0 ? fitting : content.titles;
  return (pool[rng.int(0, pool.length - 1)] as { id: string }).id;
}

function randomBudget(rng: Rng): BudgetShares {
  const m = rng.range(0.2, 0.5);
  const w = rng.range(0.2, 0.5);
  const i = rng.range(0.2, 0.5);
  const total = m + w + i;
  return { military: m / total, welfare: w / total, infrastructure: i / total };
}

function normalisePower(nations: Nation[]): void {
  for (const n of nations) {
    const total = n.factions.reduce((a, f) => a + f.power, 0);
    for (const f of n.factions) f.power /= total;
  }
}
