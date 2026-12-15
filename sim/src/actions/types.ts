import type {
  BranchId,
  TreatyKind,
  FactionId,
  LawCategoryId,
  Ministry,
  OperationId,
  Stance,
} from '../content/types';
import type {
  AirMission,
  BuildingKind,
  OwnershipLevel,
  Sector,
  OccupationPolicy,
  RebelPolicy,
  BudgetShares,
  NationId,
  PactKind,
  TradedResource,
} from '../state/types';

/**
 * Everything a player or AI can do. Both use exactly the same actions and rules.
 * Discriminated by `type`; plain data so it can be logged, replayed or sent over a network.
 */
export type Action =
  | SetBudgetAction
  | SetTaxRateAction
  | ProposeTradeDealAction
  | SetEmbargoAction
  | SetTariffAction
  | IssueBondsAction
  | RepayBondsAction
  | SetAirMissionAction
  | SetOccupationPolicyAction
  | SetRebelPolicyAction
  | BuildAction
  | CancelBuildAction
  | SetOwnershipAction
  | AnswerOfferAction
  | ProposePactAction
  | CancelPactAction
  | ProposeContractAction
  | CancelContractAction
  | SetSanctionAction
  | IssueUltimatumAction
  | ReleasePuppetAction
  | AnnexPuppetAction
  | SetTitlePresetAction
  | SetMinisterAction
  | AppointGeneralAction
  | StartNuclearProgrammeAction
  | LaunchStrikeAction
  | FireGeneralAction
  | CounterCoupAction
  | DeclareEmergencyAction
  | EndEmergencyAction
  | SelfCoupAction
  | SetRegimeAction
  | CounterRevolutionAction
  | SetResearchPrioritiesAction
  | DeclareWarAction
  | SetFrontOrdersAction
  | ProposePeaceAction
  | ProposeLawAction
  | ResolveEventAction
  | IssueDecreeAction
  | ProposeTreatyAction
  | BreakTreatyAction
  | AnswerTreatyAction
  | JoinWarAction
  | SetIntelAction
  | RunOperationAction
  | CampaignAction
  | ExposeScandalAction
  | OpposeLawAction
  | StrikeDealAction
  | CallConfidenceVoteAction;

export interface SetBudgetAction {
  type: 'setBudget';
  nationId: NationId;
  budget: BudgetShares;
}

export interface SetTaxRateAction {
  type: 'setTaxRate';
  nationId: NationId;
  taxRate: number;
}

/** PLACEHOLDER: accepted automatically if tension is low enough; real negotiation comes with diplomacy. */
export interface ProposeTradeDealAction {
  type: 'proposeTradeDeal';
  nationId: NationId;
  target: NationId;
}

/** Impose (on) or lift (off) an embargo against a neighbour. Only the imposer can lift it. */
/** Set the import tariff (0..maxTariff). Raising it costs political capital; lowering is free. */
export interface SetTariffAction {
  type: 'setTariff';
  nationId: NationId;
  rate: number;
}

/** Borrow by selling government bonds, within the credit rating's limit. */
export interface IssueBondsAction {
  type: 'issueBonds';
  nationId: NationId;
  amount: number;
}

/** Repay part of the bond debt from the treasury. */
export interface RepayBondsAction {
  type: 'repayBonds';
  nationId: NationId;
  amount: number;
}

export interface SetEmbargoAction {
  type: 'setEmbargo';
  nationId: NationId;
  target: NationId;
  on: boolean;
}

/** Change what the nation calls its state and offices. Free: titles are cosmetic. */
export interface SetTitlePresetAction {
  type: 'setTitlePreset';
  nationId: NationId;
  preset: string;
}

/**
 * Replace the minister of a ministry with a newly generated candidate (the incumbent is
 * dismissed). Costs political capital and angers the dismissed minister's faction.
 */
export interface SetMinisterAction {
  type: 'setMinister';
  nationId: NationId;
  ministry: Ministry;
}

/** Begin a nuclear weapons programme (needs nuclear fission; costs political capital, then money and uranium). */
export interface StartNuclearProgrammeAction {
  type: 'startNuclearProgramme';
  nationId: NationId;
}

/** Strike an enemy province with a nuclear weapon (only in a war; a very heavy step). */
export interface LaunchStrikeAction {
  type: 'launchStrike';
  nationId: NationId;
  warId: string;
  province: number;
}

/** Put a general in command of this nation's side of a war (free). */
export interface AppointGeneralAction {
  type: 'appointGeneral';
  nationId: NationId;
  warId: string;
  generalId: number;
}

/** Dismiss a general: costs political capital and angers the military. */
export interface FireGeneralAction {
  type: 'fireGeneral';
  nationId: NationId;
  generalId: number;
}

/**
 * Answer a coup conspiracy: `arrest` the revealed plotters (political capital, angers the military),
 * `appease` the officers with pay and promotions (money), or `sweep` for plotters with
 * counter-intelligence (political capital and money; weakens the plot and may reveal it).
 */
export interface CounterCoupAction {
  type: 'counterCoup';
  nationId: NationId;
  measure: 'arrest' | 'appease' | 'sweep';
}

/** Declare emergency powers in a crisis, or extend them another year (rising cost). */
export interface DeclareEmergencyAction {
  type: 'declareEmergency';
  nationId: NationId;
}

/** Give emergency powers up early. */
export interface EndEmergencyAction {
  type: 'endEmergency';
  nationId: NationId;
}

/** Seize absolute power (democracy or monarchy). `regime` picks personal rule or a one-party state. */
export interface SelfCoupAction {
  type: 'selfCoup';
  nationId: NationId;
  regime?: 'personal' | 'oneParty';
}

/** Change the shape of an authoritarian regime: free within a year of it starting, then costs capital. */
export interface SetRegimeAction {
  type: 'setRegime';
  nationId: NationId;
  regime: 'personal' | 'oneParty';
}

/** Answer a revolutionary movement: `concede` (free elections), `crackdown` or `reform`. */
export interface CounterRevolutionAction {
  type: 'counterRevolution';
  nationId: NationId;
  measure: 'concede' | 'crackdown' | 'reform';
}

/** Split research points over the branches (values are normalised to sum to 1). Costs a little political capital. */
export interface SetResearchPrioritiesAction {
  type: 'setResearchPriorities';
  nationId: NationId;
  priorities: Record<BranchId, number>;
}

/**
 * Declare war on a neighbour (shared border or strait). Costs political capital, more without a
 * casus belli (a grudge or a claim), which also costs war support. Not possible during a truce.
 */
export interface DeclareWarAction {
  type: 'declareWar';
  nationId: NationId;
  target: NationId;
}

/** Set the stance and objective of the nation's forces in one war. */
export interface SetFrontOrdersAction {
  type: 'setFrontOrders';
  nationId: NationId;
  warId: string;
  stance: Stance;
  /** Enemy-held province to aim the advance at, or null for none. */
  objective: number | null;
}

/** Ask for peace. Fails unless the other side would accept (see peaceAcceptable). */
export interface ProposePeaceAction {
  type: 'proposePeace';
  nationId: NationId;
  warId: string;
  /** For a winner: what to ask for (annexing also costs political capital; see systems/annex.ts). */
  terms?: 'provinces' | 'puppet' | 'annex';
}

/** Absorb one of your puppets into your nation (costs political capital by its population). */
export interface AnnexPuppetAction {
  type: 'annexPuppet';
  nationId: NationId;
  target: NationId;
}

/**
 * Propose changing a law category to another level. Costs the level's political capital (plus a
 * concession fee if a faction is bought off); a failed vote still costs part of it.
 */
export interface ProposeLawAction {
  type: 'proposeLaw';
  nationId: NationId;
  category: LawCategoryId;
  level: number;
  /** Pay extra to win over one faction's vote. */
  concession?: FactionId;
}

/** Issue a decree or start a campaign from data/decrees.json; costs political capital (and money). */
export interface IssueDecreeAction {
  type: 'issueDecree';
  nationId: NationId;
  decree: string;
}

/** Choose an option for a pending event; costs the option's political capital. */
export interface ResolveEventAction {
  type: 'resolveEvent';
  nationId: NationId;
  uid: number;
  option: string;
}

/**
 * Propose a treaty to a neighbour. An AI target decides at once; a player target gets an offer
 * to answer. Costs the treaty's political capital (half when refused).
 */
export interface ProposeTreatyAction {
  type: 'proposeTreaty';
  nationId: NationId;
  target: NationId;
  kind: TreatyKind;
}

/** End the treaty with a nation. The breaker is distrusted by everyone for a while. */
export interface BreakTreatyAction {
  type: 'breakTreaty';
  nationId: NationId;
  target: NationId;
}

/** Answer a treaty offer from an AI nation. */
export interface AnswerTreatyAction {
  type: 'answerTreaty';
  nationId: NationId;
  uid: number;
  accept: boolean;
}

/** Honour a treaty: declare war on the enemy of a partner who is at war. */
export interface JoinWarAction {
  type: 'joinWar';
  nationId: NationId;
  /** The enemy to declare war on. */
  enemy: NationId;
}

/** Set the share of revenue spent on the intelligence agency and the nation it concentrates on. */
export interface SetIntelAction {
  type: 'setIntel';
  nationId: NationId;
  share: number;
  focus: NationId | null;
}

/** Run an intelligence operation against a nation (counter-intelligence needs no target). */
export interface RunOperationAction {
  type: 'runOperation';
  nationId: NationId;
  op: OperationId;
  target?: NationId;
}

/** Propose free trade or intel sharing. An AI target decides at once. */
export interface ProposePactAction {
  type: 'proposePact';
  nationId: NationId;
  target: NationId;
  pact: PactKind;
}

export interface CancelPactAction {
  type: 'cancelPact';
  nationId: NationId;
  target: NationId;
  pact: PactKind;
}

/** A supply contract: `amount` units a year of `resource` for `years`, at today's world price. */
export interface ProposeContractAction {
  type: 'proposeContract';
  nationId: NationId;
  target: NationId;
  resource: TradedResource;
  amount: number;
  years: number;
  /** The proposer sells (true) or buys (false). */
  sells: boolean;
}

/** End a contract early: the canceller loses trust like a breaker. */
export interface CancelContractAction {
  type: 'cancelContract';
  nationId: NationId;
  id: number;
}

export interface SetSanctionAction {
  type: 'setSanction';
  nationId: NationId;
  target: NationId;
  on: boolean;
}

/** Demand tribute, a border province or a puppet state from a neighbour; refusal raises tension. */
export interface IssueUltimatumAction {
  type: 'issueUltimatum';
  nationId: NationId;
  target: NationId;
  demand: 'tribute' | 'province' | 'puppet';
}

export interface ReleasePuppetAction {
  type: 'releasePuppet';
  nationId: NationId;
  target: NationId;
}

/** Choose what this side's air force does in a war: support the fronts or bomb enemy industry. */
export interface SetAirMissionAction {
  type: 'setAirMission';
  nationId: NationId;
  warId: string;
  mission: AirMission;
}

/** Start raising one level of a building (farm, mine or factory) in one of your provinces: paid now, done after its build time. */
export interface BuildAction {
  type: 'build';
  nationId: NationId;
  province: number;
  kind: BuildingKind;
}

/** Stop the project in a province; half of the price comes back. */
export interface CancelBuildAction {
  type: 'cancelBuild';
  nationId: NationId;
  province: number;
}

/** Answer a pact, contract or ultimatum offer from an AI nation. */
export interface AnswerOfferAction {
  type: 'answerOffer';
  nationId: NationId;
  uid: number;
  accept: boolean;
}

/** Move a sector one step toward state (nationalise) or private (privatise) ownership. */
export interface SetOwnershipAction {
  type: 'setOwnership';
  nationId: NationId;
  sector: Sector;
  level: OwnershipLevel;
}

/** Choose how the government answers rebel provinces (free to change; it costs revenue to run). */
export interface SetRebelPolicyAction {
  type: 'setRebelPolicy';
  nationId: NationId;
  policy: RebelPolicy;
}

/** Change how occupied provinces are treated (costs political capital to change). */
export interface SetOccupationPolicyAction {
  type: 'setOccupationPolicy';
  nationId: NationId;
  policy: OccupationPolicy;
}

/** Opposition play (only while the player leads the opposition of `nationId`). */
export interface CampaignAction {
  type: 'campaign';
  nationId: NationId;
}
export interface ExposeScandalAction {
  type: 'exposeScandal';
  nationId: NationId;
}
export interface OpposeLawAction {
  type: 'opposeLaw';
  nationId: NationId;
  category: LawCategoryId;
}
export interface StrikeDealAction {
  type: 'strikeDeal';
  nationId: NationId;
  faction: FactionId;
}
export interface CallConfidenceVoteAction {
  type: 'callConfidenceVote';
  nationId: NationId;
}
