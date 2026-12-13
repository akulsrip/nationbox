import { parseDate } from '../core/calendar';
import type { TickLength } from '../core/calendar';
import { Rng } from '../core/rng';
import { clamp } from '../core/math';
import type { Content, GovernmentType } from '../content/types';
import { SCHEMA_VERSION } from './types';
import type { BudgetShares, GameState, Nation, Relation } from './types';

export interface WorldOptions {
  seed: number;
  nations: number;
  tickLength?: TickLength;
  /** YYYY-MM-DD. Default 1946-01-01 (placeholder; start year is still open in the brief). */
  startDate?: string;
}

export const DEFAULT_START_DATE = '1946-01-01';

/**
 * PLACEHOLDER world generator: N nations with randomised size, government and traits.
 * There is no map; every pair of nations has a relation. Deterministic in `seed`.
 */
export function createWorld(options: WorldOptions, content: Content): GameState {
  if (!Number.isInteger(options.nations) || options.nations < 2) {
    throw new Error('A world needs at least 2 nations');
  }
  const rng = Rng.fromSeed('world', options.seed);
  const e = content.balance.economy;
  const startDate = parseDate(options.startDate ?? DEFAULT_START_DATE);

  const nations: Nation[] = [];
  for (let i = 0; i < options.nations; i++) {
    const id = `n${String(i + 1).padStart(3, '0')}`;
    // Population 2..80 million, skewed towards small states.
    const population = 2 + 78 * rng.next() * rng.next();
    const government: GovernmentType = rng.chance(0.5) ? 'democracy' : 'authoritarian';
    const taxRate = clamp(rng.range(0.2, 0.35), e.minTaxRate, e.maxTaxRate);
    const civilian = population * e.civilianCapPerMillionPeople * rng.range(0.5, 0.8);
    const military = civilian * rng.range(0.03, 0.12);
    const revenue = civilian * e.outputPerCivilianIndustry * taxRate;
    const budget = randomBudget(rng);

    nations.push({
      id,
      name: `Nation ${i + 1}`,
      government,
      aiControlled: true,
      population,
      resources: {
        treasury: revenue * rng.range(0.2, 0.5),
        industry: { civilian, military },
        manpower: population * e.conscriptableShare * 0.8,
        politicalCapital: rng.range(20, 40),
        stability: rng.range(0.5, 0.7),
        warSupport: rng.range(0.2, 0.4),
      },
      policy: { taxRate, budget },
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
      },
    });
  }
  normalisePower(nations);

  const relations: Relation[] = [];
  for (let i = 0; i < nations.length; i++) {
    for (let j = i + 1; j < nations.length; j++) {
      relations.push({
        a: (nations[i] as Nation).id,
        b: (nations[j] as Nation).id,
        tension: clamp(rng.range(0.1, 0.5), 0, 1),
        trade: 0,
      });
    }
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    seed: options.seed,
    rng: rng.state(),
    config: { tickLength: options.tickLength ?? 'day', startDate },
    tick: 0,
    date: startDate,
    nations,
    relations,
  };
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
