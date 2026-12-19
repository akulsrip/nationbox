import type { GameDate, TickLength } from '../core/calendar';
import type { RngState } from '../core/rng';
import type {
  BranchId,
  LawCategoryId,
  FactionId,
  GovernmentType,
  Ministry,
  Stance,
  TreatyKind,
  UnitId,
  OperationId,
} from '../content/types';
import type { DecisionRecord } from '../ai/types';
import type { ResourceAmounts, ResourceId, WorldMap } from '../worldgen/types';

export const SCHEMA_VERSION = 41;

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
  /**
   * The generated province map. Static: never modified by ticks, so it is shared by reference
   * between states instead of being cloned every tick. To change it, build a new object.
   */
  map: WorldMap;
  /** Changing resource state per province, indexed like map.provinces. */
  provinceState: ProvinceState[];
  /** World market prices. */
  market: Market;
  nations: Nation[];
  /** The world's news record, the raw material of the papers (see systems/news.ts). */
  news: NewsState;
  /** Backstory events, oldest first (see state/backstory.ts). */
  history: HistoryEvent[];
  /**
   * One entry per unordered pair (a < b) of nations that touch (land border or strait) or are joined by a sea route.
   * PLACEHOLDER until diplomacy exists.
   */
  relations: Relation[];
  /** Wars in progress, oldest first. A pair of nations has at most one war at a time. */
  wars: War[];
  /** Alliance and trade blocs founded during play. */
  blocs: Bloc[];
  /** Trade credit between nations, repaid with interest (see systems/market.ts). */
  loans: Loan[];
  /** Long-term supply contracts between two nations (see systems/pacts.ts). */
  contracts: Contract[];
  nextContractId: number;
  /**
   * Every fall of a human-ruled nation to a coup or an assassination, oldest first. Each is that
   * player's game over; the nation passes to the AI and the rest of the world (and any other human
   * player) goes on. Per nation since schema v36 (multiplayer).
   */
  gameOvers: GameOver[];
  /**
   * Human players who were voted out and lead the opposition, at most one per nation (see
   * systems/opposition.ts). Per nation since schema v36 (multiplayer).
   */
  oppositions: Opposition[];
}

/** The player out of power: the nation is AI-run and the player works to win the next election. */
export interface Opposition {
  /** The nation the player once led. */
  nationId: NationId;
  /** The player's own character, restored if they win back office. */
  leader: Leader;
  sinceTick: number;
  /** 0..1: the player's standing with the voters. */
  support: number;
  /** The opposition's own political capital. */
  politicalCapital: number;
  /** Factions promised something for the next election. */
  deals: FactionId[];
  lastExposeTick: number;
  lastConfidenceTick: number;
  /** Law categories already opposed, with the tick of the change that was opposed. */
  opposed: Partial<Record<LawCategoryId, number>>;
  /** Elections lost while in opposition. */
  lost: number;
  /** Support that will be lost later (false accusations coming to light). */
  backlashes: { at: number; amount: number }[];
}

/** How the player's rule ended (the world keeps running). */
export interface GameOver {
  nationId: NationId;
  cause: 'coup' | 'assassination' | 'revolution' | 'conquered';
  tick: number;
}

/** How a leader came to power. */
export type LeaderCause = 'start' | 'election' | 'death' | 'coup' | 'assassination' | 'revolution';

/** Government bonds (see systems/debt.ts). */
export interface DebtState {
  /** Money owed to bond holders. */
  principal: number;
  /** Years the interest has mostly gone unpaid; reaching the limit means default. */
  missedYears: number;
  /** Tick until which the nation is shut out of the bond market after a default (0 = open). */
  closedUntil: number;
  /** How many times the nation has defaulted. */
  defaults: number;
  /** The debt-crisis warning event has fired for the current spell of missed interest. */
  warned: boolean;
}

/** The shape of an authoritarian regime. */
export type RegimeType = 'oneParty' | 'junta' | 'personal';

/** Emergency powers: rule by decree for a limited time (see systems/powers.ts). */
export interface Emergency {
  since: number;
  until: number;
  extensions: number;
  /** The executive law level to go back to when it ends. */
  previousExecutive: number;
}

/** Protests, then a mass movement, then a revolution attempt (see systems/revolution.ts). */
export interface Revolution {
  stage: 0 | 1 | 2;
  since: number;
  cooldownUntil: number;
  /** Tick of the last failed revolution, or -1. */
  lastFailed: number;
  /** Reforms lower the risk until this tick. */
  reformUntil: number;
  /** Tick of the last crackdown, or -1. */
  crackdownAt: number;
}

/** A nation's leader. The nation's `traits` copy the leader's, so a new leader shifts the AI. */
export interface Leader {
  name: string;
  /** Year of birth (fractional). The player's leader is ageless. */
  birthYear: number;
  /** Year (fractional) the leader took office. */
  sinceYear: number;
  cause: LeaderCause;
  traits: { aggressive: number; cautious: number };
}

/** Orders for one side of a war: what its forces do along the fronts. */
/** What a side's air force does in a war: support the fronts, or bomb the enemy's industry. */
export type AirMission = 'support' | 'bomb';

/** Answer to rebels: leave them, put them down by force, or give in to their demands. */
export type RebelPolicy = 'tolerate' | 'suppress' | 'concede';

/** How an occupier treats occupied provinces: lenient breeds more resistance, strict costs more to hold. */
export type OccupationPolicy = 'lenient' | 'standard' | 'strict';

export interface WarOrders {
  stance: Stance;
  airMission: AirMission;
  /** Enemy-held province the advance is aimed at, or null. */
  objective: number | null;
}

/** How a war began, which sets its effect on war support and tension. */
export type CasusBelli = 'grudge' | 'claim' | 'ally' | 'none';

export interface War {
  /** `attacker>defender@tick`. */
  id: string;
  attacker: NationId;
  defender: NationId;
  startTick: number;
  casusBelli: CasusBelli;
  orders: { attacker: WarOrders; defender: WarOrders };
  /** Divisions lost so far by each side. */
  losses: { attacker: number; defender: number };
  /** The general commanding each side (a General id of that nation), or null for none. */
  commanders: { attacker: number | null; defender: number | null };
  /** Tick a human winner first qualified to annex the loser; the peace waits a while for their choice. */
  annexSince: number | null;
}

export type GeneralTrait = 'aggressive' | 'cautious' | 'logistician';

/** An officer (see systems/generals.ts). */
/** Who is behind a coup plot: a dangerous general, or the military faction as a whole. */
export interface Plotter {
  kind: 'general' | 'faction';
  generalId: number | null;
  name: string;
}

/**
 * A coup is a conspiracy that builds in stages from the same causes as the yearly risk:
 * 0 none, 1 grumbling (rumours), 2 plot (an attempt follows after months of warnings).
 */
export interface Conspiracy {
  stage: 0 | 1 | 2;
  /** Tick the current stage began. */
  since: number;
  plotter: Plotter | null;
  /** The government knows who is behind it (interior minister, intelligence, or a sweep). */
  revealed: boolean;
  /** A counter-intelligence sweep has weakened the plot. */
  weakened: boolean;
  /** No new conspiracy forms before this tick. */
  cooldownUntil: number;
  /** Tick of the last failed attempt, or -1. */
  lastFailed: number;
  /** Tick the military was last appeased, or -1. */
  appeasedAt: number;
}

export interface General {
  id: number;
  name: string;
  birthYear: number;
  /** 0..1: how good a commander. */
  skill: number;
  /** 0..1: loyalty to the leader. */
  loyalty: number;
  /** 0..1: wants power. */
  ambition: number;
  trait: GeneralTrait;
  /** 0..1: how well known and liked among the people and the army. */
  popularity: number;
  victories: number;
}

/** A province changing hands during the backstory. */
export interface HistoryEvent {
  year: number;
  type: 'provinceTaken';
  /** The nation that lost the province. */
  from: NationId;
  /** The nation that took it. */
  to: NationId;
  province: number;
}

export const TRADED = ['food', 'timber', 'ore', 'fuel', 'goods', 'uranium', 'rareMetals'] as const;
export type TradedResource = (typeof TRADED)[number];

/** Everything a nation can hold in store: the six raw resources plus manufactured goods. */
export type StockId = ResourceId | 'goods';
export type Stockpile = Record<StockId, number>;

/** What can be built in a province (see systems/construction.ts). */
export const BUILDINGS = ['farm', 'mine', 'factory'] as const;
export type BuildingKind = (typeof BUILDINGS)[number];

/** A building level under construction (see systems/construction.ts). */
export interface ConstructionProject {
  province: number;
  kind: BuildingKind;
  /** Days of work done, and days it takes in total. */
  progress: number;
  total: number;
  /** What was paid up front (half comes back if cancelled). */
  paid: number;
}

/** Agreements beyond treaties: free trade (no tariffs, full trade share) and intel sharing. */
export type PactKind = 'freeTrade' | 'intelSharing';

/** A fixed supply of one resource at a fixed price until `until`; breaking it costs trust. */
export interface Contract {
  id: number;
  seller: NationId;
  buyer: NationId;
  resource: TradedResource;
  /** Units per year. */
  amount: number;
  /** Money per unit, fixed when signed. */
  price: number;
  since: number;
  until: number;
  /** Years in which the contract was not fulfilled; at the limit it is broken. */
  missedYears: number;
  /** Who failed to deliver or pay most recently. */
  fault: NationId | null;
}

/** Goods bought on credit: the borrower owes the lender `balance` and repays it with interest. */
export interface Loan {
  lender: NationId;
  borrower: NationId;
  balance: number;
  /** Years of missed repayments; at the default limit the loan is written off. */
  missedYears: number;
}

export interface Market {
  /** Current world price per unit of each traded resource. */
  price: Record<TradedResource, number>;
}

export interface GameConfig {
  tickLength: TickLength;
  startDate: GameDate;
}

export interface Nation {
  id: NationId;
  /** Generated from the capital's culture (see worldgen/names.ts). */
  name: string;
  /** Index into map.cultures: the culture of the capital province. */
  culture: number;
  government: GovernmentType;
  /** Id of the ideology (data/ideologies.json); see systems/ideology.ts. */
  ideology: string;
  /** Id of the title preset (data/titles.json) naming the state and its offices. */
  titlePreset: string;
  /** Share of all techs unlocked, 0..1 (kept up to date as techs unlock). */
  techLevel: number;
  /** Controlled by the AI (all nations in Milestone 1). */
  aiControlled: boolean;
  /**
   * Multiplayer: the AI only stands in for an absent human ruler (disconnected). The AI decides, but
   * the leader is still the player's: ageless, and a coup or assassination is that player's fall.
   */
  aiCover: boolean;
  /** Millions of people. */
  population: number;
  /** Province indices (into map.provinces) owned by this nation, capital first. */
  provinces: number[];
  /** Province index of the capital. */
  capital: number;
  resources: Resources;
  /** Raw resources held in storage. Food and timber spoil slowly. */
  stockpile: Stockpile;
  /**
   * Extraction capacity: how much of the provinces' potential output the nation can actually
   * work. Grown from the infrastructure budget. See systems/resources.ts.
   */
  extraction: number;
  policy: Policy;
  /** Unlocked techs, research priorities and progress (see systems/research.ts). */
  research: ResearchState;
  /** Divisions by type (fractions allowed: a division can be worn down). Follows military industry. */
  forces: Record<UnitId, number>;
  /** One minister per ministry, in the order of MINISTRIES. */
  cabinet: Minister[];
  factions: Faction[];
  /** Current level (0..2) of each law category, and how recently it changed. */
  laws: Record<LawCategoryId, LawState>;
  /** What the laws add up to right now (derived each tick, see systems/laws.ts). */
  lawEffects: LawEffects;
  /** How an authoritarian state is run; null in democracies and monarchies. */
  regime: RegimeType | null;
  /** Tick the current regime began (free changes of regime within a year of it). */
  regimeSince: number;
  /** Tick of the last self-coup attempt, or -1. */
  lastSelfCoup: number;
  /** Emergency powers (democracies and monarchies), or null. */
  emergency: Emergency | null;
  /** The staged build-up to a revolution (authoritarian states). */
  revolution: Revolution;
  parliament: ParliamentState;
  events: EventsState;
  /** Import tariff, 0..maxTariff: raises revenue but cuts imports and annoys exporters. */
  tariff: number;
  /** Air strength (fighters and bombers), built from military industry like divisions. */
  air: number;
  /** Naval strength; only coastal nations build a navy. */
  navy: number;
  /** 0..maxBombed share of industrial output lost to enemy bombing; recovers over time. */
  bombed: number;
  /** 0..1 share of sea trade cut off by an enemy navy this tick. */
  blockade: number;
  /** Nuclear programme and arsenal (see systems/nuclear.ts). */
  nuclear: NuclearState;
  occupationPolicy: OccupationPolicy;
  /** How the government answers rebel provinces (see systems/rebels.ts). */
  rebelPolicy: RebelPolicy;
  /** Social classes and regional living standard (see systems/population.ts). */
  pop: PopulationState;
  /** Government bonds and defaults (see systems/debt.ts). */
  debt: DebtState;
  /** Who owns each sector (see systems/ownership.ts). */
  ownership: Record<Sector, SectorOwnership>;
  /** Years of rule the leader is spared, from decrees; resets with a new leader. */
  fatigueRelief: number;
  /** A building plot against the leader, or none (see systems/coups.ts). */
  conspiracy: Conspiracy;
  /** Building levels being raised, at most one per province (see systems/construction.ts). */
  construction: ConstructionProject[];
  /** The last province to break away from this nation, or null. */
  lastSecession: { tick: number; to: NationId } | null;
  /** The nation this one is a puppet (client state) of, or null. */
  overlord: NationId | null;
  /**
   * Set when another nation annexed this one: it keeps its entry (so news, history and saved
   * references still resolve) but holds nothing and takes no part in the world (see systems/annex.ts).
   */
  defunct: { tick: number; by: NationId } | null;
  /** Annexed populations still being absorbed: each costs political capital and stability until `until`. */
  integrating: { from: NationId; until: number; population: number }[];
  /** Nations this one sanctions: no trade with them, and partners' trade with them is cut. */
  sanctions: NationId[];
  diplomacy: DiplomacyState;
  intel: IntelState;
  /** The officer corps (see systems/generals.ts). */
  generals: General[];
  nextGeneralId: number;
  /** The current leader (see systems/leaders.ts). */
  leader: Leader;
  /** The leader's personality traits (0..1), copied from `leader.traits` when the leader changes. */
  traits: { aggressive: number; cautious: number };
  /** Most recent AI decisions with their reasons, newest last. */
  recentDecisions: DecisionRecord[];
  /** Figures from the last tick, kept for AI context and stats. */
  lastTick: NationTickStats;
  /** Income and expenses, per year (see systems/cash.ts). */
  cash: CashLedger;
}

/** An event waiting for a decision. */
export interface PendingEvent {
  uid: number;
  template: string;
  since: number;
  /** The minister the event is about (by ministry and name when it happened), if any. */
  ministry: Ministry | null;
  ministerName: string | null;
  /** That minister's faction. */
  faction: FactionId | null;
}

export interface EventRecord {
  template: string;
  tick: number;
  option: string;
  /** True when nobody chose in time and the default option was taken. */
  auto: boolean;
  ministerName: string | null;
}

export interface EventsState {
  nextUid: number;
  pending: PendingEvent[];
  /** Follow-up events waiting for their tick. */
  scheduled: {
    template: string;
    at: number;
    ministry: Ministry | null;
    ministerName: string | null;
    faction: FactionId | null;
  }[];
  history: EventRecord[];
  lastFired: Record<string, number>;
  /** Temporary effects from event options; folded into the law effects while they last. */
  modifiers: { label: string; until: number; output: number; stability: number }[];
}

export interface LawState {
  /** Level now in force, 0..2. */
  level: number;
  /** The level before the last change; effects blend from it over the phase-in. */
  from: number;
  /** Tick of the last change (negative or 0 for laws that never changed). */
  since: number;
}

/** What all laws add up to; fractions added to 1 except stability and unrestSuppression. */
export interface LawEffects {
  output: number;
  revenue: number;
  manpower: number;
  welfare: number;
  research: number;
  stability: number;
  unrestSuppression: number;
  /** Political capital per year added by laws. */
  politicalCapital: number;
  /** Fraction added to the yearly coup risk. */
  coupRisk: number;
}

export interface ParliamentState {
  /** Seat share per faction (the parties), summing to 1. */
  seats: Record<FactionId, number>;
  /** Tick of the next election (democracies only), else null. */
  nextElection: number | null;
  lastElection: number;
  /** 0..1: how much of the electorate backed the government at the last election. */
  mandate: number;
}

export interface ResearchState {
  /** Ids of unlocked techs. */
  techs: string[];
  /** Share of research points per branch; sums to 1. */
  priorities: Record<BranchId, number>;
  /** Points collected toward the next tech of each branch. */
  progress: Record<BranchId, number>;
}

/** A cabinet minister: a generated character. All traits 0..1. */
export interface Minister {
  ministry: Ministry;
  name: string;
  skill: number;
  /** Low loyalty with high ambition makes a resignation likely. */
  loyalty: number;
  ambition: number;
  /** The faction this minister is tied to. */
  faction: FactionId;
}

/** What changes in a province over time; its fixed capacities are in the map. */
export interface ProvinceState {
  /** 0..1 productivity of renewable land (farmland, forest); falls when overworked. */
  health: { food: number; timber: number };
  /** Finite reserves left (same units as map.provinces[i].resources). */
  reserves: Record<'ore' | 'fuel' | 'uranium' | 'rareMetals', number>;
  /**
   * Deposit size discovered here since the start, in the same units as the map's resources. It
   * adds to the reserves and to the yearly flow the province can yield (see systems/discovery.ts).
   */
  found: Record<'ore' | 'fuel' | 'uranium' | 'rareMetals', number>;
  /**
   * 0..1 separatist unrest. Only provinces whose culture differs from their owner's build it;
   * the real value keeps building under repression (see systems/cultures.ts).
   */
  unrest: number;
  /** The nation holding this province by force, or null when its owner holds it. */
  occupier: NationId | null;
  /** 0..1 entrenchment of whoever holds the province, building while it is not attacked. */
  entrench: number;
  /** 0..1 progress of the current attack on this province; at 1 it falls. */
  progress: number;
  /** Building levels (0..maxLevel) raised in this province by its owner (see systems/construction.ts). */
  build: Record<BuildingKind, number>;
  /** 0..1 nuclear devastation: yields nothing in proportion, heals slowly (see systems/nuclear.ts). */
  devastation: number;
  /** 0..1 partisan resistance against an occupier; zero while the owner holds the province. */
  resistance: number;
  /** 0..1 rebel control of the province; from 0.5 the rebels hold it (see systems/rebels.ts). */
  rebels: number;
  /** Years the rebels have held the province almost entirely; long enough and it secedes. */
  rebelYears: number;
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

/** Shares of yearly revenue spent on each line (explicit budget; the sum may be above or below 1). */
export interface BudgetShares {
  military: number;
  welfare: number;
  infrastructure: number;
  research: number;
}

export const BUDGET_CATEGORIES = ['military', 'welfare', 'infrastructure', 'research'] as const;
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
  /** Money value of goods traded between the two nations over the last tick. */
  trade: number;
  /** Trade deal in force: full trade share instead of the no-deal share. */
  deal: boolean;
  /** The nation that imposed an embargo (all trade blocked), or null. */
  embargo: NationId | null;
  /** No war can start between the pair before this tick (set by a peace). */
  truceUntil: number;
  /** Length of shared land border, in map cell edges. */
  border: number;
  /** Number of sea links between the two nations' provinces. */
  seaLinks: number;
  /** Old grudges from the backstory: `a` toward `b` and `b` toward `a`, 0..1, fading over time. */
  grudge: { a: number; b: number };
  /**
   * Length of the shortest water route between the closest coastal provinces, as a fraction of
   * the map width (0 for land neighbours). Routes follow open water and never cross land.
   */
  distance: number;
  /** Liking between the two nations, 0..1 (symmetric). */
  opinion: number;
  /** Memory of kept and broken promises between the pair, 0..1. */
  trust: number;
  /** The treaty in force between the pair, if any (`by` is the proposer; for a guarantee, the guarantor). */
  treaty: Treaty | null;
  /** Pacts in force between the pair (free trade, intel sharing). */
  pacts: PactKind[];
}

export interface Treaty {
  kind: TreatyKind;
  since: number;
  by: NationId;
}

export const SECTORS = ['agriculture', 'extraction', 'industry'] as const;
export type Sector = (typeof SECTORS)[number];
export type OwnershipLevel = 'private' | 'mixed' | 'state';

export interface SectorOwnership {
  level: OwnershipLevel;
  /** Tick of the last change (for the cooldown); -1 = never. */
  since: number;
}

export const CLASSES = ['workers', 'farmers', 'middle', 'elite'] as const;
export type ClassId = (typeof CLASSES)[number];

/** One social class: its share of the people, how well it lives and what it thinks of the government. */
export interface ClassState {
  /** 0..1; the four shares sum to 1. */
  share: number;
  /** 0..1 living standard (food, goods, welfare, taxes, stability). */
  living: number;
  /** 0..1 opinion of the government; follows living standard slowly. */
  opinion: number;
}

export interface PopulationState {
  classes: Record<ClassId, ClassState>;
  /** Population-weighted mean living standard of the provinces (regions), 0..1. */
  regional: number;
  /** The province that lives worst, or null. */
  poorest: number | null;
}

export interface TreatyOffer {
  uid: number;
  from: NationId;
  kind: TreatyKind;
  since: number;
}

/** What an AI nation offers the player in a pact offer. */
export type OfferBody =
  | { kind: 'pact'; pact: PactKind }
  | { kind: 'contract'; resource: TradedResource; amount: number; years: number; sells: boolean }
  | { kind: 'ultimatum'; demand: 'tribute' | 'province' | 'puppet' };

/** A pact, supply contract or ultimatum from an AI nation waiting for the player's answer. */
export interface PactOffer {
  uid: number;
  from: NationId;
  body: OfferBody;
  since: number;
}

export interface DiplomacyState {
  /** 0..1: how much the world distrusts this nation after broken treaties; fades over time. */
  betrayal: number;
  /** Treaty offers from AI nations waiting for the player's answer. */
  offers: TreatyOffer[];
  /** Pact, contract and ultimatum offers from AI nations (see systems/offers.ts). */
  pactOffers: PactOffer[];
  nextOfferUid: number;
}

/** One operation the agency ran (or one run against the nation that was noticed). */
export interface IntelRecord {
  tick: number;
  op: OperationId;
  /** The nation that ran it (for incidents) or the target (for the agency's own log). */
  other: NationId | null;
  success: boolean;
  exposed: boolean;
  note: string;
}

export interface BeliefError {
  army: number;
  tech: number;
  stability: number;
}

export interface IntelState {
  /** Share of yearly revenue spent on the agency, 0..maxShare. */
  share: number;
  /** The nation the agency concentrates on (AI nations pick their top rival). */
  focus: NationId | null;
  /** 0..1 agent network per target nation (missing = 0). */
  network: Record<NationId, number>;
  /** 0..1 freshness of gathered intel per target; fades within about a year. */
  fresh: Record<NationId, number>;
  /**
   * Standing error (-1..1) in this nation's picture of each other nation's army, tech and stability.
   * It drifts like a random walk, fades slowly, and shrinks when a gather-intel operation succeeds.
   * How much of it shows depends on knowledge (see believedView in systems/intel.ts).
   */
  error: Record<NationId, BeliefError>;
  /** 0..1 counter-intelligence boost from operations; fades. */
  counter: number;
  /** No new operation before this tick. */
  nextOpAt: number;
  /** Operations this agency ran, newest last. */
  log: IntelRecord[];
  /** Exposed foreign operations against this nation, newest last. */
  incidents: IntelRecord[];
}

/** A nation's nuclear programme and arsenal. */
export interface NuclearState {
  /** A programme is under way (progress 0..1; a first weapon needs the atomic weapons tech). */
  programme: boolean;
  progress: number;
  /** Warheads (fractional while being built); only the whole part can be used. */
  warheads: number;
  /** A weapon has been tested or used: the world knows. */
  tested: boolean;
  /** The programme has been exposed to the world (before or without a test). */
  revealed: boolean;
  /** Tick of the last strike, or -1. */
  lastStrike: number;
}

export type NewsKind =
  | 'debtDefault'
  | 'nuclearProgramme'
  | 'nuclearTest'
  | 'nuclearStrike'
  | 'warDeclared'
  | 'peace'
  | 'treatySigned'
  | 'treatyBroken'
  | 'election'
  | 'electionsSuspended'
  | 'electionsRestored'
  | 'emergency'
  | 'selfCoup'
  | 'protests'
  | 'revolution'
  | 'event'
  | 'tech'
  | 'incident'
  | 'resignation'
  | 'coup'
  | 'coupRumour'
  | 'coupPlot'
  | 'coupFailed'
  | 'assassination'
  | 'succession'
  | 'blockade'
  | 'rebellion'
  | 'secession'
  | 'annexation'
  | 'rumour';

/** One notable thing that happened (or, for a planted rumour, was claimed to happen). */
export interface NewsEntry {
  id: number;
  tick: number;
  kind: NewsKind;
  /** The nations involved; the first is `a` in the story text, the second `b`. */
  nations: NationId[];
  /** The nation whose press frames the story (and who looks bad in bad news). */
  subject: NationId;
  polarity: 'good' | 'bad' | 'neutral';
  /** Template id, tech label, treaty kind, ministry, operation or rumour line. */
  detail: string | null;
  importance: number;
  /** Set when a foreign agency planted this false story. */
  planted: NationId | null;
  debunked: boolean;
}

export interface NewsState {
  nextId: number;
  log: NewsEntry[];
}

export interface Bloc {
  id: string;
  kind: 'alliance' | 'trade';
  name: string;
  members: NationId[];
  founded: number;
}

/** Annualised figures from the most recent tick. */
export interface NationTickStats {
  output: number;
  revenue: number;
  upkeep: number;
  spending: number;
  welfareEffect: number;
  /** Annualised money spent on research. */
  researchSpend: number;
  maxTension: number;
  /** Population-weighted mean separatist unrest over the nation's provinces, 0..1 (real, not the visible part). */
  unrest: number;
  resources: ResourceTickStats;
  trade: TradeTickStats;
}

export const CASH_INCOME = ['taxes', 'stateProfit', 'exports', 'tariffs', 'other'] as const;
export type CashIncomeKey = (typeof CASH_INCOME)[number];
export const CASH_EXPENSE = [
  'military',
  'welfare',
  'infrastructure',
  'research',
  'intelligence',
  'militaryUpkeep',
  'buildings',
  'imports',
  'interest',
  'construction',
  'other',
] as const;
export type CashExpenseKey = (typeof CASH_EXPENSE)[number];

/**
 * Where the money goes (see systems/cash.ts). `income` and `expense` are yearly figures smoothed over
 * about a year; `tick` holds this tick's raw amounts until they are folded in. "other" is whatever moved
 * the treasury outside the regular lines (decrees, events, laws, loans, bonds, one-off deals).
 */
export interface CashLedger {
  income: Record<CashIncomeKey, number>;
  expense: Record<CashExpenseKey, number>;
  tick: { income: Record<CashIncomeKey, number>; expense: Record<CashExpenseKey, number> };
  /** Treasury at the end of the previous tick. */
  lastEnd: number;
  /** Share of the budget lines cut last tick for lack of money (0 = paid in full). */
  cut: number;
  /** Bonds the nation was forced to sell to pay its budget, and when. */
  autoBond: { tick: number; amount: number } | null;
  /** Share of the intelligence line that was paid last tick (1 = in full). */
  intelFunded: number;
}

/** Annualised trade figures from the most recent tick. */
export interface TradeTickStats {
  imports: Record<TradedResource, number>;
  exports: Record<TradedResource, number>;
  /** Smoothed share of demand met by imports, 0..1 (about a year of memory). */
  dependence: Record<TradedResource, number>;
  /** Money earned by exports minus money paid for imports (incl. shipping). */
  balance: number;
}

export interface ResourceTickStats {
  /** Share of full potential output being extracted, 0..1. */
  coverage: number;
  /** Annual production of each resource. */
  production: ResourceAmounts;
  /** Annual production of manufactured goods. */
  goodsProduction: number;
  /** Share of demand met this tick (1 when there is no demand). */
  satisfaction: Record<TradedResource, number>;
  /** Multipliers 0..1 on civilian output and military growth from input shortages. */
  civilianFactor: number;
  militaryFactor: number;
  /** Mean health of renewable land, 0..1. */
  health: number;
}
