import { parseDate } from '../core/calendar';
import type { TickLength } from '../core/calendar';
import { Rng } from '../core/rng';
import { emptyEvents } from '../systems/events';
import { emptyConspiracy } from '../systems/coups';
import { emptyLawEffects, startingLaws } from '../systems/laws';
import { initialParliament } from '../systems/parliament';
import { clamp, clamp01 } from '../core/math';
import { runBackstory } from './backstory';
import type { Content, EraDef, GovernmentType } from '../content/types';
import { startingLeader } from '../systems/leaders';
import { startingOwnership } from '../systems/ownership';
import { pickIdeology } from '../systems/ideology';
import { initialPopulation } from '../systems/population';
import { generateCabinet } from '../systems/ministers';
import { initialCorps } from '../systems/generals';
import { startingTechs } from '../systems/research';
import { initialForces } from '../systems/war';
import { emptyTrade, initialMarket, proximity } from '../systems/market';
import {
  calibrateResources,
  emptyAmounts,
  emptyStock,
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
import { newLedger } from '../systems/cash';
import { SCHEMA_VERSION } from './types';
import type { BudgetShares, GameState, Nation, ParliamentState, Relation } from './types';

export interface WorldOptions {
  seed: number;
  /** Default 6 (data/worldgen.json). */
  nations?: number;
  /** Target province count. Default: about 12.5 per nation (75 for 6 nations). */
  provinces?: number;
  tickLength?: TickLength;
  /** YYYY-MM-DD. Default 1946-01-01 (placeholder; start year is still open in the brief). */
  startDate?: string;
  /** Years of backstory before the start date. Default from data/balance.json (30); 0 turns it off. */
  backstoryYears?: number;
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
  const startDate = parseDate(options.startDate ?? DEFAULT_START_DATE);
  const backstory = runBackstory(
    baseMap,
    assignNations(baseMap, nationCount),
    options.seed,
    startDate.year,
    options.backstoryYears ?? content.balance.backstory.years,
    content,
  );
  const layout = backstory.layout;
  const era = eraFor(startDate.year, content);

  const rng = Rng.fromSeed('world', options.seed);
  const e = content.balance.economy;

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
  const ideoRng = Rng.fromSeed('ideology', options.seed);
  const techRng = Rng.fromSeed('tech', options.seed);
  const meanPopulation =
    layout.nations.reduce(
      (a, n) =>
        a + n.provinces.reduce((s, id) => s + (baseMap.provinces[id] as Province).population, 0),
      0,
    ) / layout.nations.length;
  const cabinetRng = Rng.fromSeed('ministers', options.seed);
  const leaderRng = Rng.fromSeed('leaders', options.seed);
  const nations: Nation[] = layout.nations.map((seed, i) => {
    const id = `n${String(i + 1).padStart(3, '0')}`;
    const owned = seed.provinces.map((p) => baseMap.provinces[p] as Province);
    const population = owned.reduce((a, p) => a + p.population, 0);
    const government = pickGovernment(era, govRng);
    const taxRate = clamp(rng.range(0.2, 0.35), e.minTaxRate, e.maxTaxRate);
    const civilian = population * e.civilianCapPerMillionPeople * rng.range(0.5, 0.8);
    const military = civilian * rng.range(0.03, 0.12);
    const revenue = civilian * e.outputPerCivilianIndustry * taxRate;
    const budget = randomBudget(rng, content);
    const startTreasury = revenue * e.startTreasuryYears * rng.range(0.9, 1.1);
    // Start techs: the era's, shifted by the nation's size and a little noise (years of progress).
    const rawLevel = clamp01(
      era.techBaseline +
        content.balance.backstory.techSizeSpread * clamp(population / meanPopulation - 1, -1, 1) +
        techRng.range(-1, 1) * content.balance.backstory.techNoise,
    );
    const startTechs = startingTechs(era, startDate.year, rawLevel, content);

    const culture = (baseMap.provinces[seed.capital] as Province).culture;
    const traits = { aggressive: rng.next(), cautious: rng.next() };
    return {
      id,
      name: nationNames[i] as string,
      culture,
      government,
      ideology: pickIdeology(startDate.year, government, ideoRng, content),
      titlePreset: pickPreset(government, titleRng, era, content),
      techLevel: startTechs.length / Math.max(1, content.techs.length),
      research: {
        techs: startTechs,
        priorities: {
          agriculture: 0.26,
          industry: 0.22,
          extraction: 0.2,
          science: 0.2,
          military: 0.08,
          air: 0.02,
          naval: 0.01,
          nuclear: 0.01,
        },
        progress: {
          agriculture: 0,
          industry: 0,
          extraction: 0,
          science: 0,
          military: 0,
          air: 0,
          naval: 0,
          nuclear: 0,
        },
      },
      forces: initialForces(military, startTechs, content),
      aiControlled: true,
      aiCover: false,
      population,
      provinces: [...seed.provinces],
      capital: seed.capital,
      resources: {
        treasury: startTreasury,
        industry: { civilian, military },
        manpower: population * e.conscriptableShare * 0.8,
        politicalCapital: rng.range(20, 40),
        stability: rng.range(0.5, 0.7),
        warSupport: rng.range(0.2, 0.4),
      },
      stockpile: emptyStock(),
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
      laws: startingLaws(government, content),
      lawEffects: emptyLawEffects(),
      regime: government === 'authoritarian' ? 'personal' : null,
      regimeSince: 0,
      lastSelfCoup: -1,
      emergency: null,
      revolution: {
        stage: 0,
        since: 0,
        cooldownUntil: 0,
        lastFailed: -1,
        reformUntil: -1,
        crackdownAt: -1,
      },
      events: emptyEvents(),
      tariff: 0,
      air: military * content.balance.war.air.perMilitaryIndustry,
      navy: 0,
      bombed: 0,
      blockade: 0,
      occupationPolicy: 'standard',
      debt: { principal: 0, missedYears: 0, closedUntil: 0, defaults: 0, warned: false },
      ownership: startingOwnership(government),
      pop: initialPopulation(),
      rebelPolicy: 'tolerate',
      fatigueRelief: 0,
      conspiracy: emptyConspiracy(),
      construction: [],
      lastSecession: null,
      overlord: null,
      defunct: null,
      integrating: [],
      sanctions: [],
      diplomacy: { betrayal: 0, offers: [], pactOffers: [], nextOfferUid: 1 },
      intel: {
        share: content.balance.intel.defaultShare,
        focus: null,
        network: {},
        fresh: {},
        error: {},
        counter: 0,
        nextOpAt: 0,
        log: [],
        incidents: [],
      },
      parliament: {
        seats: {} as ParliamentState['seats'],
        nextElection: null,
        lastElection: 0,
        mandate: 0,
      },
      nuclear: {
        programme: false,
        progress: 0,
        warheads: 0,
        tested: false,
        revealed: false,
        lastStrike: -1,
      },
      generals: initialCorps(baseMap, culture, startDate.year, options.seed, id, content),
      nextGeneralId: content.balance.generals.count + 1,
      leader: startingLeader(baseMap, culture, startDate.year, traits, leaderRng, content),
      traits,
      recentDecisions: [],
      cash: newLedger(startTreasury),
      lastTick: {
        output: civilian * e.outputPerCivilianIndustry,
        revenue,
        upkeep: military * e.militaryUpkeep,
        spending: 0,
        researchSpend: 0,
        welfareEffect: 0.5,
        maxTension: content.balance.interactions.tensionMean,
        unrest: 0,
        resources: {
          coverage: 1,
          production: emptyAmounts(),
          goodsProduction: 0,
          satisfaction: {
            food: 1,
            timber: 1,
            ore: 1,
            fuel: 1,
            goods: 1,
            uranium: 1,
            rareMetals: 1,
          },
          civilianFactor: 1,
          militaryFactor: 1,
          health: 1,
        },
        trade: emptyTrade(),
      },
    };
  });
  normalisePower(nations);
  const parliamentRng = Rng.fromSeed('parliament', options.seed);
  for (const nation of nations) {
    nation.parliament = initialParliament(
      { tick: 0, config: { tickLength: options.tickLength ?? 'day', startDate } },
      nation,
      content,
      parliamentRng,
    );
  }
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
    news: { nextId: 1, log: [] },
    seed: options.seed,
    rng: rng.state(),
    config: { tickLength: options.tickLength ?? 'day', startDate },
    tick: 0,
    date: startDate,
    map,
    provinceState,
    market: initialMarket(content),
    history: backstory.history,
    nations,
    relations: relationsFromMap(map, layout.owner, nations, rng, content, backstory.grudge),
    wars: [],
    blocs: [],
    loans: [],
    contracts: [],
    nextContractId: 1,
    gameOvers: [],
    oppositions: [],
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
  grudge: readonly (readonly number[])[],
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
      const ai = Math.floor(k / 1000);
      const bi = k % 1000;
      const g = {
        a: (grudge[ai] as readonly number[])[bi] as number,
        b: (grudge[bi] as readonly number[])[ai] as number,
      };
      const tension = clamp(
        rng.range(0.1, 0.5) * (0.4 + 0.6 * near) +
          content.balance.backstory.startTensionPerGrudge * (g.a + g.b),
        0,
        1,
      );
      const dip = content.balance.diplomacy;
      return {
        a: (nations[ai] as Nation).id,
        b: (nations[bi] as Nation).id,
        tension,
        opinion: clamp(dip.opinionBase + dip.opinionPerTension * tension, 0, 1),
        trust: dip.startTrust,
        treaty: null,
        pacts: [],
        grudge: g,
        trade: 0,
        deal: false,
        embargo: null,
        truceUntil: 0,
        border: v.border,
        seaLinks: v.seaLinks,
        // Distance only matters for pairs without a land border.
        distance: v.border > 0 || !Number.isFinite(v.distance) ? 0 : v.distance,
      };
    });
}

/** An AI nation's title preset: one that fits its government type, picked from its own stream. */
function pickPreset(government: GovernmentType, rng: Rng, era: EraDef, content: Content): string {
  const fitting = content.titles.filter((p) => p.government === government);
  const pool = fitting.length > 0 ? fitting : content.titles;
  const weights = pool.map((p) => era.titleWeights[p.id] ?? 1);
  return (pool[weightedIndex(weights, rng)] as { id: string }).id;
}

/** Index drawn with probability proportional to the weights (one draw from the stream). */
function weightedIndex(weights: readonly number[], rng: Rng): number {
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rng.next() * total;
  for (let i = 0; i < weights.length; i++) {
    roll -= weights[i] as number;
    if (roll < 0) return i;
  }
  return weights.length - 1;
}

const GOVERNMENT_ORDER: readonly GovernmentType[] = ['democracy', 'authoritarian', 'monarchy'];

function pickGovernment(era: EraDef, rng: Rng): GovernmentType {
  const weights = GOVERNMENT_ORDER.map((g) => era.governmentWeights[g]);
  return GOVERNMENT_ORDER[weightedIndex(weights, rng)] as GovernmentType;
}

/** The era profile for a start year (the last era if the year is past the table, the first if before). */
export function eraFor(year: number, content: Content): EraDef {
  const found = content.eras.find((e) => year >= e.fromYear && year <= e.toYear);
  if (found) return found;
  const first = content.eras[0] as EraDef;
  return year < first.fromYear ? first : (content.eras[content.eras.length - 1] as EraDef);
}

function randomBudget(rng: Rng, content: Content): BudgetShares {
  const [lo, hi] = content.balance.research.startShare;
  const research = rng.range(lo, hi);
  const m = rng.range(0.2, 0.5);
  const w = rng.range(0.2, 0.5);
  const i = rng.range(0.2, 0.5);
  const total = (m + w + i) / (1 - research);
  const scale = content.balance.economy.startBudgetTotal;
  return {
    military: (m / total) * scale,
    welfare: (w / total) * scale,
    infrastructure: (i / total) * scale,
    research: research * scale,
  };
}

function normalisePower(nations: Nation[]): void {
  for (const n of nations) {
    const total = n.factions.reduce((a, f) => a + f.power, 0);
    for (const f of n.factions) f.power /= total;
  }
}
