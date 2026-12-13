import type { GameDate, TickLength } from '../core/calendar';
import type { RngState } from '../core/rng';
import type { FactionId, GovernmentType } from '../content/types';
import type { DecisionRecord } from '../ai/types';

export const SCHEMA_VERSION = 1;

export type NationId = string;

/**
 * The whole game, as plain serialisable data: no classes, Maps, functions or cycles.
 * Arrays are kept in a fixed order (nations by id) so iteration is deterministic.
 */
export interface GameState {
  schemaVersion: typeof SCHEMA_VERSION;
  seed: number;
  /** World RNG for simulation randomness (AI uses its own derived streams). */
  rng: RngState;
  config: GameConfig;
  /** Ticks elapsed since the start date. */
  tick: number;
  date: GameDate;
  nations: Nation[];
  /** One entry per unordered nation pair (a < b). PLACEHOLDER until diplomacy exists. */
  relations: Relation[];
}

export interface GameConfig {
  tickLength: TickLength;
  startDate: GameDate;
}

export interface Nation {
  id: NationId;
  /** PLACEHOLDER: real names come from the culture/name generator. */
  name: string;
  government: GovernmentType;
  /** Controlled by the AI (all nations in Milestone 1). */
  aiControlled: boolean;
  /** Millions of people. */
  population: number;
  resources: Resources;
  policy: Policy;
  factions: Faction[];
  /** PLACEHOLDER leader traits (0..1), standing in for leader personality. */
  traits: { aggressive: number; cautious: number };
  /** Most recent AI decisions with their reasons, newest last. */
  recentDecisions: DecisionRecord[];
  /** Figures from the last tick, kept for AI context and stats. */
  lastTick: NationTickStats;
}

export interface Resources {
  /** Money. Never negative (debt comes later). */
  treasury: number;
  industry: { civilian: number; military: number };
  /** Millions of people available for conscription. */
  manpower: number;
  politicalCapital: number;
  /** 0..1 */
  stability: number;
  /** 0..1 */
  warSupport: number;
}

export interface Policy {
  /** 0..1 share of economic output taken as revenue. */
  taxRate: number;
  budget: BudgetShares;
}

/** Shares of discretionary spending; sum to 1. */
export interface BudgetShares {
  military: number;
  welfare: number;
  infrastructure: number;
}

export const BUDGET_CATEGORIES = ['military', 'welfare', 'infrastructure'] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

export interface Faction {
  id: FactionId;
  /** 0..1 */
  approval: number;
  /** 0..1; all factions of a nation sum to 1. */
  power: number;
}

export interface Relation {
  a: NationId;
  b: NationId;
  /** 0..1 rivalry tension. */
  tension: number;
  /** Trade volume over the last month. */
  trade: number;
}

/** Annualised figures from the most recent tick. */
export interface NationTickStats {
  output: number;
  revenue: number;
  upkeep: number;
  spending: number;
  welfareEffect: number;
  maxTension: number;
}
