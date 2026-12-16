import type { ResourceId } from '../worldgen/types';

/** Credit rating of a government: A is safest, D is shut out of borrowing. */
export type CreditRating = 'A' | 'B' | 'C' | 'D';

/** Shapes of the JSON content in data/. */

export type FactionId = 'military' | 'business' | 'workers' | 'ideological' | 'regional';
export type GovernmentType = 'democracy' | 'authoritarian' | 'monarchy';

/** The five cabinet ministries (intelligence comes with the intelligence system). */
export type Ministry = 'finance' | 'interior' | 'foreign' | 'defence' | 'industry' | 'intelligence';

/** Inputs a faction's approval can depend on (all roughly 0..1). See systems/factions.ts. */
export type ApprovalDriver =
  | 'militaryShare'
  | 'welfareShare'
  | 'infrastructureShare'
  | 'taxRate'
  | 'welfareEffect'
  | 'tension'
  | 'stability'
  | 'conscription'
  | 'minorityUnrest';

export interface FactionDef {
  id: FactionId;
  name: string;
  basePower: number;
  approval: { base: number } & Partial<Record<ApprovalDriver, number>>;
}

export interface GovernmentDef {
  id: GovernmentType;
  name: string;
  /** Per year: base + perStability x stability + perMandate x the parliamentary mandate (0..1). */
  politicalCapitalPerYear: { base: number; perStability: number; perMandate: number };
  stabilityModifier: number;
  /** How parliament treats laws: majority vote, elite veto, or advisory (strongest two factions). */
  parliament: 'vote' | 'veto' | 'advisory';
  /** 0..1 share of separatist unrest hidden from stability and factions (it still builds). */
  unrestSuppression: number;
}

export type TitleRole =
  | 'headOfState'
  | 'headOfGovernment'
  | 'parliament'
  | 'representative'
  | 'ministerFinance'
  | 'ministerInterior'
  | 'ministerForeign'
  | 'ministerDefence'
  | 'ministerIntelligence'
  | 'ministerIndustry';

/** A naming preset: what a nation calls its state, offices and bodies. */
export interface TitlePreset {
  id: string;
  label: string;
  /** The government type this preset fits (used when generating AI nations). */
  government: GovernmentType;
  /** State name template; {nation} is replaced by the nation's name. */
  stateForm: string;
  titles: Record<TitleRole, string>;
}

export interface EraDef {
  id: string;
  label: string;
  fromYear: number;
  toYear: number;
  governmentWeights: Record<GovernmentType, number>;
  titleWeights: Record<string, number>;
  /** Starting technology level, 0..1. */
  techBaseline: number;
}

export type BranchId =
  'agriculture' | 'industry' | 'extraction' | 'science' | 'military' | 'air' | 'naval' | 'nuclear';

export type TechEffectKind =
  | 'foodYield'
  | 'timberYield'
  | 'civilianOutput'
  | 'extractionEfficiency'
  | 'researchSpeed'
  | 'attack'
  /** Raises air strength and air superiority. */
  | 'airPower'
  /** Raises naval strength and blockade power. */
  | 'navyPower'
  | 'defence'
  /** Raises supply (ore and fuel go further at the front). */
  | 'supply'
  /** Raises the speed of rebuilding divisions at war. */
  | 'mobilisation';

export interface TechDef {
  id: string;
  label: string;
  branch: BranchId;
  /** The year this tech naturally appears; researching it earlier costs more. */
  historicalYear: number;
  /** Research points for a reference-sized economy. */
  cost: number;
  effects: { kind: TechEffectKind; amount: number }[];
}

export type UnitId = 'infantry' | 'armour' | 'artillery' | 'motorised';

/** A division type (data/units.json). Strengths are per division, before stance, terrain and supply. */
export interface UnitDef {
  id: UnitId;
  label: string;
  attack: number;
  defence: number;
  /** Millions of people to raise one division. */
  manpower: number;
  ore: number;
  fuel: number;
  /** Share of newly built divisions that are of this type; shares sum to 1 over all types. */
  buildShare: number;
  /** Tech a nation needs before it builds this type; its share goes to the other types until then. */
  requiresTech?: string;
}

export type Stance = 'hold' | 'defend' | 'advance';

/** PLACEHOLDER war numbers (data/balance.json "war"); see docs/war.md. */
export interface WarBalance {
  /** Combat is resolved every this many days. */
  combatEveryDays: number;
  /** Divisions a nation keeps per unit of military industry. */
  divisionsPerMilitaryIndustry: number;
  /** Share of the gap between wanted and actual forces closed per year. */
  buildRatePerYear: number;
  /** At war the force target is raised by this share. */
  mobilisationTargetBonus: number;
  /** At war divisions are rebuilt this many times faster. */
  mobilisationBuildFactor: number;
  /** Supply lost per province held abroad, and its cap. */
  advanceSupplyPenalty: number;
  maxAdvanceSupplyPenalty: number;
  declareCost: number;
  /** Extra political capital for declaring war without a casus belli. */
  noCasusBelliCost: number;
  /** War support lost at once by declaring without a casus belli. */
  noCasusBelliWarSupport: number;
  peaceCost: number;
  /** Ticks during which a pair that made peace cannot fight again, in years. */
  truceYears: number;
  /** A war this old with a war score this close to zero ends in a white peace (nobody can move). */
  stalemateYears: number;
  /** PLACEHOLDER air war (see docs/war.md). */
  air: {
    perMilitaryIndustry: number;
    ore: number;
    fuel: number;
    supportEffect: number;
    attritionPerWeek: number;
    bombExtraAttrition: number;
    bombDamagePerWeek: number;
    maxBombed: number;
    bombRecoveryPerYear: number;
  };
  /** PLACEHOLDER navy and blockades. */
  navy: {
    perMilitaryIndustry: number;
    ore: number;
    fuel: number;
    lossPerWeek: number;
    minNavy: number;
    blockadeMaxEffect: number;
  };
  /** PLACEHOLDER occupation policy and partisans. */
  occupation: {
    resistancePerYear: number;
    cultureBonus: number;
    decayPerYear: number;
    policyResistance: Record<'lenient' | 'standard' | 'strict', number>;
    policyCapital: Record<'lenient' | 'standard' | 'strict', number>;
    policyStability: Record<'lenient' | 'standard' | 'strict', number>;
    policyChangeCost: number;
    supplyPenalty: number;
    stabilityPerYear: number;
  };
  stalemateScore: number;
  /** Tension held at least this high between nations at war. */
  warTension: number;
  stance: Record<Stance, { attack: number; defence: number }>;
  /** Border length counted for a strait crossing, and its attack factor. */
  straitWeight: number;
  straitAttackFactor: number;
  /** Defence factor per unit of province elevation (0..1). */
  terrainDefencePerElevation: number;
  entrenchPerWeek: number;
  /** Defence bonus at full entrenchment. */
  maxEntrenchBonus: number;
  /** Losses per week per unit of enemy strength engaged. */
  lethality: number;
  /** Most of the engaged forces that can be lost in one combat round. */
  maxLossShare: number;
  /** Attack over defence needed before a province starts to fall. */
  breakthroughRatio: number;
  advancePerWeek: number;
  /** Most progress a province can make toward falling in one week, however lopsided the odds. */
  maxAdvancePerWeek: number;
  progressDecayPerWeek: number;
  /** Extra weight for front pairs that lead to the objective province. */
  objectiveWeight: number;
  /** Supply: share lost per share of own provinces occupied, and the floor. */
  occupiedSupplyPenalty: number;
  minSupply: number;
  /** War support lost per share of forces lost, and per year of war. */
  warSupportPerLossShare: number;
  warWearinessPerYear: number;
  /** Stability target change per share of own provinces occupied, and when war support is low. */
  stabilityPerOccupiedShare: number;
  stabilityPerLowWarSupport: number;
  /** Extra military faction power target while at war. */
  militaryPowerAtWar: number;
  /** Political capital the occupier loses per occupied province per year. */
  occupationPoliticalCapitalPerYear: number;
  /** Casus belli: grudge or claim at least this strong counts as one. */
  casusBelliThreshold: number;
  peace: {
    /** War score (own view) at which a side can impose its terms. */
    winScore: number;
    /** Losing side accepts when its war support is below this. */
    surrenderWarSupport: number;
    /** A beaten side gives in when its manpower pool, or its army, falls below these shares. */
    exhaustedManpowerShare: number;
    exhaustedForcesShare: number;
    /** A refusing winner accepts after this many years of war. */
    stalemateYears: number;
    /** Winner accepts a loser's request when its own war support is below this. */
    winnerWarSupport: number;
    /** Score at which the loser surrenders automatically. */
    autoSurrenderScore: number;
    /** A nation never gives up its capital, and keeps at least this many provinces. */
    minProvincesLeft: number;
    grudgePerLoss: number;
    /** Tension after a peace. */
    tensionAfterPeace: number;
  };
  ai: {
    /** Base reluctance to start a war, subtracted from the desire. */
    reluctance: number;
    tension: number;
    grudge: number;
    claims: number;
    strengthEdge: number;
    warSupport: number;
    aggressive: number;
    cautious: number;
    /** Ratio of own to enemy strength at which advance becomes attractive. */
    advanceRatio: number;
    /** Share of the war score deficit that makes the AI sue for peace. */
    sueScore: number;
    sueWarSupport: number;
    /** Added to the urge to declare war once the whole world has been at peace for peaceRestYears. */
    peaceRestlessness: number;
    peaceRestYears: number;
  };
}

export type OperationId =
  | 'gatherIntel'
  | 'stealTech'
  | 'sabotage'
  | 'fundRebels'
  | 'propaganda'
  | 'counterIntel'
  | 'assassinate';

export interface StoryText {
  headline: string;
  body: string;
}

export interface DomesticWhen {
  workersLivingBelow?: number;
  farmersLivingBelow?: number;
  middleLivingBelow?: number;
  foodBelow?: number;
  foodAbove?: number;
  stabilityBelow?: number;
  stabilityAbove?: number;
  warSupportBelow?: number;
  atWar?: boolean;
  taxAbove?: number;
  workersBelow?: number;
  /** A coup conspiracy has reached at least this stage (1 grumbling, 2 plot). */
  coupStage?: number;
  /** The authoritarianism meter is at least this (0..100). */
  meterAbove?: number;
  /** A revolution movement has reached at least this stage (1 protests, 2 mass movement). */
  revolutionStage?: number;
  /** This event template came up (or was resolved) within the last two issues. */
  recentEvent?: string;
}

/** Story templates (data/newspaper.json). */
export interface NewspaperContent {
  world: Record<
    | 'warDeclared'
    | 'peace'
    | 'treatySigned'
    | 'treatyBroken'
    | 'election'
    | 'electionsSuspended'
    | 'emergency'
    | 'selfCoup'
    | 'protests'
    | 'revolution'
    | 'electionsRestored'
    | 'tech'
    | 'incident'
    | 'resignation'
    | 'rumour'
    | 'debtDefault'
    | 'nuclearProgramme'
    | 'nuclearTest'
    | 'nuclearStrike'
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
    | 'retracted'
    | 'quiet',
    StoryText & { spin?: string; spinBody?: string }
  > & { rumourLines: string[] };
  events: Record<string, { polarity: 'good' | 'bad'; headline: string; spin?: string }>;
  domestic: { id: string; when: DomesticWhen; honest: StoryText; state: StoryText }[];
  pamphlets: (StoryText & { faction: FactionId })[];
}

/** An intelligence operation (data/intel.json). */
export interface OperationDef {
  id: OperationId;
  name: string;
  description: string;
  /** Hostile operations risk a diplomatic incident even when they succeed. */
  hostile: boolean;
  needsTarget: boolean;
  /** Political capital cost. */
  cost: number;
  /** Money cost as a share of the nation's yearly revenue. */
  money: number;
  /** Network (0..1) needed in the target nation. */
  minNetwork: number;
  /** Multiplier on the chance of being exposed (default 1). */
  exposeFactor?: number;
  /** Base success chance before network, chief skill and counter-intelligence. */
  base: number;
}

export interface IntelContent {
  operations: OperationDef[];
}

export interface Balance {
  newspaper: {
    issueDays: number;
    maxStories: number;
    maxPerNation: number;
    logKept: number;
    logMaxAgeIssues: number;
    /** Chance bad news about a nation is dropped, by its press freedom level (0, 1, 2). */
    suppress: number[];
    /** Chance bad news that was not dropped is spun, by press freedom level. */
    spin: number[];
    /** Knowledge (0..1) at which an observer sees through a state-controlled press. */
    revealKnowledge: number;
    domesticMax: number;
    /** Hidden unrest above which the domestic paper leaks pamphlets. */
    pamphletUnrest: number;
    /** Faction approval below which a pamphlet from that faction appears. */
    pamphletApproval: number;
    /** Chance a licensed (level 1) domestic paper prints the state version of a story. */
    licensedStateChance: number;
    propagandaStability: number;
    propagandaIdeological: number;
  };
  intel: {
    defaultShare: number;
    maxShare: number;
    /** Network growth per year per unit of share (before the focus split). */
    pointsScale: number;
    /** Share of the yearly network growth that goes to the focus nation. */
    focusShare: number;
    networkDecayPerYear: number;
    freshDecayPerYear: number;
    /** How strongly the intelligence chief's skill (-1..1) swings network growth and success. */
    skillEffect: number;
    successNetworkWeight: number;
    successCounterWeight: number;
    /** Knowledge floor for any neighbour (borders and sea routes show something). */
    neighbourKnowledge: number;
    /** Knowledge floor for treaty partners at or above allyRank (intel sharing). */
    allyKnowledge: number;
    allyRank: number;
    networkKnowledgeWeight: number;
    freshKnowledgeWeight: number;
    exposeOnFailure: number;
    exposeOnHostileSuccess: number;
    exposeOnGatherSuccess: number;
    incidentTension: number;
    incidentOpinion: number;
    incidentTrust: number;
    failureNetworkLoss: number;
    cooldownYears: number;
    secretPolicePerShare: number;
    secretPoliceCap: number;
    counterPerShare: number;
    counterOpBoost: number;
    counterDecayPerYear: number;
    stealFraction: number;
    sabotageIndustry: number;
    rebelsStability: number;
    rebelsRegionalApproval: number;
    shareChangeCost: number;
    logKept: number;
    /** Widest relative error of a belief at zero knowledge (0.9 = up to +-90%). */
    beliefWidth: number;
    /** Share of that width applied to army strength (rough strength is always visible), tech and stability. */
    beliefArmyShare: number;
    beliefTechShare: number;
    beliefStabilityShare: number;
    /** How fast the stored error random-walks, and how fast it decays back toward zero, per year. */
    beliefDriftPerYear: number;
    beliefDecayPerYear: number;
    /** Share of the stored error left after a successful gather-intel operation. */
    gatherSharpen: number;
    /** Knowledge below which the AI prefers scouting before declaring war. */
    scoutBeforeWar: number;
  };
  pacts: {
    freeTradeCost: number;
    intelSharingCost: number;
    freeTradeScore: number;
    intelSharingScore: number;
    freeTradeMinOpinion: number;
    intelSharingMinOpinion: number;
    cancelTrustLoss: number;
    intelShareFactor: number;
    contractCost: number;
    contractMinYears: number;
    contractMaxYears: number;
    contractMaxShare: number;
    contractMinOpinion: number;
    contractMinTrust: number;
    contractMissedLimitYears: number;
    contractBreachTrustLoss: number;
    contractBreachBetrayal: number;
    sanctionCost: number;
    sanctionPartnerShare: number;
    sanctionTensionPerYear: number;
    ultimatumCost: number;
    ultimatumTributeYears: number;
    ultimatumTributeRatio: number;
    ultimatumProvinceRatio: number;
    ultimatumPuppetRatio: number;
    ultimatumRefuseTension: number;
    ultimatumRefuseOpinion: number;
    ultimatumAcceptOpinion: number;
    puppetTributeShare: number;
    puppetBreakPerYear: number;
    puppetWinScore: number;
    releaseOpinion: number;
  };
  annex: {
    /** War score the winner needs (and the loser's capital occupied) to annex a nation. */
    winScore: number;
    /** Political capital: base + per million people, capped; same culture pays `sameCultureCost` of it. */
    costBase: number;
    costPerMillion: number;
    costMax: number;
    sameCultureCost: number;
    /** Shares of the treasury and stockpile that pass to the annexer. */
    treasuryShare: number;
    stockpileShare: number;
    /** Rebels in annexed provinces: base, factor for same culture, extra for strict occupation, extra per missing opinion. */
    rebelsBase: number;
    rebelsSameCulture: number;
    rebelsStrict: number;
    rebelsOpinion: number;
    rebelsMax: number;
    unrestBump: number;
    /** Years of integration; each year costs political capital per million annexed and a stability drag. */
    integrationYears: number;
    integrationCapitalPerMillion: number;
    integrationStability: number;
    /** World reaction: opinion drop and tension rise for every nation with a relation to the annexer. */
    opinionDrop: number;
    neighbourOpinionDrop: number;
    sizeOpinionDrop: number;
    tensionRise: number;
    neighbourTensionRise: number;
    sameCultureReaction: number;
    /** Grudge of nations sharing the annexed culture toward the annexer. */
    grudge: number;
    /** Years a human winner may take to choose terms once annexing is possible. */
    waitYears: number;
    ai: {
      base: number;
      aggressive: number;
      nationalist: number;
      sameCulture: number;
      loserSize: number;
      worldShare: number;
      provincesBase: number;
      puppetBase: number;
    };
  };
  diplomacy: {
    startTrust: number;
    opinionRate: number;
    /** Most binding commitments (guarantees given, defensive pacts, alliances) a nation can hold. */
    maxCommitments: number;
    trustRate: number;
    trustPerYearTreaty: number;
    betrayalFadePerYear: number;
    breakBetrayal: number;
    warBreakBetrayal: number;
    breakOpinion: number;
    opinionBase: number;
    opinionPerTension: number;
    opinionPerDeal: number;
    opinionPerKin: number;
    opinionPerTreaty: number;
    opinionPerEmbargo: number;
    opinionPerGrudge: number;
    opinionPerBloc: number;
    opinionWeight: number;
    trustWeight: number;
    threatWeight: number;
    commonEnemyBonus: number;
    failedCostShare: number;
    joinCost: number;
    ideologyApprovalHit: number;
    ratifyMinYes: number;
    offerExpiryYears: number;
    blocMinMembers: number;
    blocTensionRelief: number;
    blocCheckEveryYears: number;
  };
  events: {
    sizePressure: number;
    repressionPressure: number;
    incumbencyPressure: number;
    autoResolveYears: number;
    historyKept: number;
    calmAfter: number;
    calmSlope: number;
    rateScale: number;
  };
  laws: {
    electionYears: number;
    electionNoise: number;
    seatsApprovalWeight: number;
    minYesShare: number;
    opposeThreshold: number;
    concessionCost: number;
    concessionApproval: number;
    failedCostShare: number;
    vetoStance: number;
    vetoApproval: number;
    vetoPower: number;
    imposedApprovalHit: number;
    phaseInYears: number;
    minYearsBetweenChanges: number;
    approvalPerStance: number;
    transitionStability: number;
    /** Share of the votes cast a democracy needs to change a constitution law. */
    constitutionMajority: number;
  };
  authoritarianism: {
    /** Weight of each law in the 0..100 meter (sums to 1). */
    weights: Record<
      'elections' | 'executive' | 'courts' | 'security' | 'civilRights' | 'pressFreedom',
      number
    >;
    /** Opinion lost per 100 points of meter difference between two nations. */
    opinionPerGap: number;
    /** Extra hidden unrest at meter 100 (scaled from 0 at meter 50). */
    unrestPerMeter: number;
    /** Mandate bonus a democracy with managed elections enjoys. */
    managedMandateBonus: number;
    /** Stability shock when an authoritarian state turns democratic. */
    democratisationShock: number;
    /** Years until the first free election after democratisation. */
    firstElectionYears: number;
    /** Yearly share of support an opposition leader loses once their nation is no longer a democracy. */
    undergroundDecayPerYear: number;
    /** What each authoritarian sub-type adds. */
    regimes: Record<
      'oneParty' | 'junta' | 'personal',
      { politicalCapital: number; coupRisk: number; stance: Partial<Record<FactionId, number>> }
    >;
    /** Years before an AI junta hands over to a civilian-looking regime. */
    juntaYears: number;
    /** Political capital to change the regime after the free first year. */
    setRegimeCost: number;
    /** Chance a personal ruler's death throws the AI nation into a succession crisis. */
    personalSuccessionCrisis: number;
    personalSuccessionStability: number;
    /** Opinion and trust lost with democracies when a state turns authoritarian, gained when it opens. */
    flipOpinion: number;
    flipTrust: number;
  };
  powers: {
    emergencyStability: number;
    emergencyCost: number;
    extensionCostFactor: number;
    emergencyYears: number;
    emergencyIdeologicalHit: number;
    /** Chance (times 1 - military approval) that declaring emergency powers gets the player impeached. */
    emergencyImpeachChance: number;
    selfCoupMinMilitary: number;
    selfCoupCost: number;
    selfCoupBase: number;
    selfCoupPerMilitary: number;
    selfCoupPerInterior: number;
    selfCoupPerIntel: number;
    selfCoupPerLoyalty: number;
    selfCoupMin: number;
    selfCoupMax: number;
    selfCoupStability: number;
    selfCoupIdeologicalApproval: number;
    selfCoupOpinion: number;
    selfCoupTrust: number;
  };
  revolution: {
    base: number;
    perUnrest: number;
    perLowStability: number;
    perAngryWorkers: number;
    perAngryBloc: number;
    perFatigue: number;
    startFactor: number;
    protestMonths: number;
    movementMonths: number;
    advancePerYear: number;
    attemptPerYear: number;
    fizzlePerYear: number;
    riskRef: number;
    cooldownYears: number;
    attemptBase: number;
    attemptPerUnrest: number;
    attemptPerLowStability: number;
    attemptMin: number;
    attemptMax: number;
    /** Chance the movement is crushed outright when the attempt fails (otherwise it just ends). */
    failStability: number;
    concedeCost: number;
    crackdownCost: number;
    crackdownBackfire: number;
    crackdownStability: number;
    crackdownWorkersApproval: number;
    reformCost: number;
    reformMoney: number;
    reformYears: number;
    reformFactor: number;
    /** Share of successful revolutions that end in a one-party state rather than a democracy. */
    oneParty: number;
    stabilityAfter: number;
  };
  economy: {
    outputPerCivilianIndustry: number;
    civilianGrowthPerMoney: number;
    civilianCapPerMillionPeople: number;
    civilianDepreciation: number;
    militaryGrowthPerMoney: number;
    militaryDepreciation: number;
    militaryUpkeep: number;
    manpowerPerMilitaryIndustry: number;
    conscriptableShare: number;
    workforceShare: number;
    minLabourFactor: number;
    reserveYearsOfRevenue: number;
    /** Opening treasury, in years of revenue. */
    startTreasuryYears: number;
    /** Opening budget lines add up to this share of revenue (explicit budget: spent exactly). */
    startBudgetTotal: number;
    /** The four budget lines may add up to at most this share of revenue. */
    maxBudgetTotal: number;
    /** Memory (years) of the smoothed cash-flow figures. */
    cashMemoryYears: number;
    welfareReferencePerMillion: number;
    populationGrowth: number;
    populationGrowthPerStability: number;
    minTaxRate: number;
    maxTaxRate: number;
  };
  politics: {
    maxPoliticalCapital: number;
    /** Capital above this slowly drains (unspent influence goes stale). */
    politicalCapitalComfort: number;
    /** Share of the capital above the comfort level lost per year. */
    politicalCapitalBleedPerYear: number;
    budgetChangeCost: number;
    taxChangeCost: number;
    stabilityBase: number;
    stabilityPerFactionSatisfaction: number;
    stabilityPerWelfareEffect: number;
    stabilityTaxThreshold: number;
    stabilityPerExcessTax: number;
    stabilityPerTension: number;
    stabilityPerFoodShortage: number;
    stabilityAdjustRate: number;
    warSupportBase: number;
    warSupportPerTension: number;
    warSupportPerMilitaryApproval: number;
    warSupportAdjustRate: number;
    factionApprovalAdjustRate: number;
    factionPowerAdjustRate: number;
    militaryPowerPerMilitaryRatio: number;
    militaryPowerPerTension: number;
  };
  resources: {
    /** World supply / world demand at the start, per resource (see calibrateResources). */
    calibration: Record<'food' | 'timber' | 'ore' | 'fuel' | 'uranium' | 'rareMetals', number>;
    depletionRatePerYear: number;
    /** PLACEHOLDER deposit discovery (see systems/discovery.ts). */
    discovery: {
      /** Chance per nation per year of finding a new deposit, at the reference infrastructure share. */
      chancePerYear: number;
      /** Infrastructure budget share at which the chance is exactly chancePerYear. */
      referenceInfrastructure: number;
      /** Largest chance multiplier from spending. */
      maxSpendFactor: number;
      /** Relative odds of each resource being the one found. */
      weights: Record<'ore' | 'fuel' | 'uranium' | 'rareMetals', number>;
      /** Size of a find as a share of the world's initial total of that resource. */
      sizeShare: Record<'ore' | 'fuel' | 'uranium' | 'rareMetals', number>;
      /** Finds are scaled by a random factor in [1 - spread, 1 + spread]. */
      sizeSpread: number;
    };
    capacityPerUnit: Record<ResourceId, number>;
    foodPerMillion: number;
    civilianUse: { timber: number; ore: number; fuel: number };
    militaryUse: { ore: number; fuel: number };
    /**
     * PLACEHOLDER manufactured goods and advanced inputs. Goods: civilian industry makes
     * perCivilian goods a year each (x input factor, civilian-output techs, factories); people want
     * demandPerMillion x population x (1 + demandPerTech x techs). Rare metals: industry uses
     * rarePerIndustryTech per unit of industry per tech known. Uranium: civilian industry uses
     * uraniumPerIndustryTech per unit per industry-branch tech.
     */
    advanced: {
      goodsPerCivilian: number;
      goodsDemandPerMillion: number;
      goodsDemandPerTech: number;
      rarePerIndustryTech: number;
      uraniumPerIndustryTech: number;
      /** Stability target change per unit of goods shortage (negative). */
      stabilityPerGoodsShortage: number;
      /** Share of military growth lost at zero rare-metal supply. */
      rareMilitaryPenalty: number;
      /** Share of research speed lost at zero rare-metal supply. */
      rareResearchPenalty: number;
      /** Share of civilian output lost at zero uranium supply (power). */
      uraniumCivilianPenalty: number;
    };
    /** PLACEHOLDER era-dependent demand: what industry uses changes with technology. */
    era: {
      /** Timber use falls by this share per tech (steel and plastics replace wood), down to timberFloor. */
      timberPerTech: number;
      timberFloor: number;
      /** Fuel use rises by this share per industry-branch tech (engines, power, plastics). */
      fuelPerIndustryTech: number;
      /** Ore use rises by this share per tech. */
      orePerTech: number;
    };
    /** PLACEHOLDER province construction (see systems/construction.ts). */
    construction: {
      maxLevel: number;
      /** Cost of the first level, in years of revenue; each further level costs one more times this. */
      costYears: Record<'farm' | 'mine' | 'factory', number>;
      /** Yearly upkeep as a share of the building's cost. */
      upkeepShare: number;
      /** Yield bonus per level: farm = food and timber, mine = finite output, factory = goods. */
      farmBonus: number;
      mineBonus: number;
      factoryBonus: number;
      /** The AI spends at most this share of its treasury on one build, and only above this many years of revenue in reserve. */
      aiSpendShare: number;
      aiReserveYears: number;
      /** Days of work for the lowest, middle and top level (other levels interpolate); same for every kind. */
      buildDays: { first: number; middle: number; last: number };
      /** Concurrent projects = 1 + floor(civilian industry / this). */
      slotPerIndustry: number;
      /** Infrastructure budget share that gives the full speed-up, and that speed-up (0.25 = +25%). */
      infraSpeedFull: number;
      infraSpeedMax: number;
      /** Share of the up-front price returned when a project is cancelled. */
      cancelRefund: number;
    };
    stockDecayPerYear: Record<ResourceId | 'goods', number>;
    startingStockYears: number;
    startingCoverage: [number, number];
    sustainableCoverage: number;
    regrowthPerYear: number;
    overharvestPerYear: number;
    minHealth: number;
    minInputFactor: number;
    extractionDepreciation: number;
    extractionGrowthPerMoney: number;
    extractionShareOfInfrastructure: number;
  };
  research: {
    /** Research points per unit of money spent on research. */
    pointsPerMoney: number;
    /** Annual output of a reference-sized economy: tech costs scale with output / this. */
    referenceOutput: number;
    /** Multiplier on every tech cost (tree size versus pacing). */
    costScale: number;
    /** Extra cost per year a tech is researched ahead of its historical year (soft gating). */
    aheadPenaltyPerYear: number;
    /** Cost cut per related nation that already has the tech, up to the cap. */
    catchupPerNation: number;
    catchupCap: number;
    /** Political capital for changing research priorities, and the AI's step size. */
    priorityChangeCost: number;
    priorityStep: number;
    /** Years of tech progress per 1.0 of start tech level above or below the era baseline. */
    techYearsPerLevel: number;
    /** Start research budget share range. */
    startShare: [number, number];
    /** Reference share for the AI's "already large" penalty. */
    shareReference: number;
    /** PLACEHOLDER: standing AI wish for research spending, before the other reasons. */
    baselineNeed: number;
    /** How strongly the AI resists spending above shareReference on research. */
    saturationSlope: number;
  };
  backstory: {
    /** Years of history simulated before the start date (0 turns the backstory off). */
    years: number;
    stepYears: number;
    /** A nation only takes land from a neighbour at least this many times as powerful in population. */
    minPowerRatio: number;
    /** Chance per step that a nation with a big enough power edge takes a province. */
    takeChance: number;
    /** Added to a loser's grudge against the taker. */
    grudgePerLoss: number;
    /** Grudge multiplier per step. */
    grudgeKeptPerStep: number;
    cultureBonus: number;
    startTensionPerGrudge: number;
    tensionMeanPerGrudge: number;
    dealTensionPenaltyPerGrudge: number;
    /** Share of a grudge forgotten per year of play. */
    grudgeFadePerYear: number;
    /** Tech level spread by size: +-this at twice or half the mean population. */
    techSizeSpread: number;
    techNoise: number;
  };
  /** PLACEHOLDER leader, coup and assassination numbers (data/balance.json "leaders"). */
  /** PLACEHOLDER rebellions, secession and incumbency fatigue (see systems/rebels.ts). */
  ideology: {
    /** Opinion pull between two nations per point of affinity (+1 same, +0.5 close, -1 opposed). */
    opinionPerAffinity: number;
    /** Treaty acceptance score per point of affinity. */
    dealPerAffinity: number;
    /** Ideological-bloc approval target shift: (fit of ideology with government - 0.5) x this. */
    fitApproval: number;
    /** Chance a new leader brings a different ideology. */
    leaderShiftChance: number;
    /** Yearly chance to adopt the ideology of the best-liked neighbour (opinion above spreadOpinion). */
    spreadChancePerYear: number;
    spreadOpinion: number;
    /** Ideological bloc approval lost when the ideology changes. */
    shiftApprovalHit: number;
  };
  population: {
    /** Class shares by industrialisation i (civilian industry / cap, 0..1): farmers = farmersBase - farmersPerIndustry x i, etc. */
    farmersBase: number;
    farmersPerIndustry: number;
    farmersMin: number;
    eliteShare: number;
    middleBase: number;
    middlePerIndustry: number;
    /** Yearly pull of class shares toward their targets. */
    shareAdjustRate: number;
    /** Yearly pull of opinion toward living standard. */
    opinionAdjustRate: number;
    /** Share of a linked faction's approval target that comes from class opinion. */
    factionBlend: number;
    /** Tax rate at which the middle class and farmers lose all their tax comfort. */
    taxPain: number;
    /** Extra separatist unrest target per point of poverty (living below 0.5) in a minority province. */
    unrestPerPoverty: number;
    /** A class below this living standard makes the domestic paper. */
    paperBelow: number;
  };
  ownership: {
    /** Share of national output from each sector. */
    sectorWeight: Record<'agriculture' | 'extraction' | 'industry', number>;
    /** State share of a sector at each level. */
    stateShare: Record<'private' | 'mixed' | 'state', number>;
    /** Output lost at full state ownership of everything (scaled by weight and state share). */
    efficiencyLoss: number;
    /** Share of state-owned output that goes to the treasury as profit. */
    stateProfit: number;
    /** Wartime: military growth multiplier = 1 + warControl x (state share of industry - 0.5). */
    warControl: number;
    /** Compensation paid (years of revenue x weight) per step of nationalisation. */
    compensationYears: number;
    /** Cash received (share of the compensation price) per step of privatisation. */
    saleShare: number;
    politicalCapitalCost: number;
    cooldownYears: number;
    /** Faction approval changes per step. */
    nationaliseBusinessHit: number;
    nationaliseWorkersGain: number;
    privatiseWorkersHit: number;
    privatiseBusinessGain: number;
    /** AI: state share of industry it wants, by government type, and extra at war. */
    aiWantedState: Record<'democracy' | 'monarchy' | 'authoritarian', number>;
    aiWarState: number;
    /** The AI changes ownership only with this much political capital left over. */
    aiReserve: number;
  };
  rebels: {
    /** Rebels grow in a province whose unrest is above unrestThreshold while stability is below stabilityThreshold. */
    unrestThreshold: number;
    stabilityThreshold: number;
    growPerYear: number;
    decayPerYear: number;
    /** Rebels at or above this control the province (no yield). */
    holdAt: number;
    /** Rebels at or above this for secedeYears (and stability below secedeStability) break the province away. */
    secedeAt: number;
    secedeYears: number;
    secedeStability: number;
    /** A nation never secedes below this many provinces. */
    minProvinces: number;
    /** Suppress: rebels lost per year, unrest regained per year, revenue share paid per year. */
    suppressPerYear: number;
    suppressUnrestPerYear: number;
    suppressCost: number;
    /** Concede: rebels and unrest lost per year, revenue share paid per year. */
    concedePerYear: number;
    concedeUnrestPerYear: number;
    concedeCost: number;
    /** Stability target change per share of population under rebel control (negative). */
    stabilityPerRebelShare: number;
    /** Stability target bonus while conceding to rebels (appeasement). */
    concedeStability: number;
    /** Years a nation must wait after losing a province before it can lose another. */
    secessionCooldownYears: number;
    /** Supply lost at full rebel share. */
    supplyPenalty: number;
    /** Stability lost by the nation when a province secedes. */
    secessionStability: number;
    /** Fatigue = (years in office - relief) / fatigueYears, capped at 1. */
    fatigueYears: number;
    stabilityPerFatigue: number;
    coupPerFatigue: number;
  };
  /** PLACEHOLDER coup conspiracies (data/balance.json "coups"; see docs/coups.md). */
  coups: {
    /** A conspiracy starts at this x the yearly coup risk. */
    startFactor: number;
    /** Minimum months of grumbling, then of plotting, before an attempt. */
    grumbleMonths: number;
    plotMonths: number;
    /** After the minimum, yearly rates to move up a stage and to attempt. */
    advancePerYear: number;
    attemptPerYear: number;
    /** Yearly chance a plot dissolves when the risk is low: fizzlePerYear x (1 - risk / riskRef). */
    fizzlePerYear: number;
    riskRef: number;
    /** Years without a new conspiracy after one ends. */
    cooldownYears: number;
    /** Chance the plotters are named when the plot starts: base + per interior skill + per intelligence chief skill. */
    detectBase: number;
    detectPerInterior: number;
    detectPerIntel: number;
    /** Attempt success: base + perMilitary x power x (1 - approval) + general x popularity - interior x skill - agency x agency share - weakened. */
    attemptBase: number;
    attemptPerMilitary: number;
    attemptGeneral: number;
    attemptInterior: number;
    attemptAgency: number;
    attemptWeakened: number;
    attemptMin: number;
    attemptMax: number;
    /** If false, every attempt succeeds. If true a failed attempt is survived at a cost. */
    survivesFailure: boolean;
    failStability: number;
    failMilitaryApproval: number;
    /** Counter-measures. */
    arrestCost: number;
    arrestApproval: number;
    arrestStability: number;
    appeaseMoney: number;
    appeaseApproval: number;
    appeaseLoyalty: number;
    appeaseLoyaltyAll: number;
    appeaseCooldownYears: number;
    appeaseDefuseFromPlot: number;
    appeaseDefuseFromGrumble: number;
    sweepCost: number;
    sweepMoney: number;
    sweepReveal: number;
    sweepRevealPerIntel: number;
  };
  leaders: {
    /** Age range of a new leader. */
    minAge: number;
    maxAge: number;
    /** Starting leaders have ruled for a random 0..this many years. */
    maxStartTenure: number;
    /** Death chance per year is deathPerYear x (age - deathFromAge) from that age on. */
    deathFromAge: number;
    deathPerYear: number;
    /** A democratic leader past this many years in office is always replaced at the next election. */
    termLimitYears: number;
    /** Chance a democratic leader is replaced at an election: this x (1 - mandate). */
    electionReplaceChance: number;
    /** Yearly coup chance: coupBase + coupPerLowStability x max(0, 0.5 - stability) + coupPerMilitary x military power x (1 - military approval) + coupPerTenureYear x years in office, scaled by the interior minister (1 + coupInteriorSwing x (0.5 - skill)). */
    coupBase: number;
    coupPerLowStability: number;
    coupPerMilitary: number;
    coupPerTenureYear: number;
    coupInteriorSwing: number;
    /** Stability lost, and military faction approval and power gained, when a coup succeeds. */
    coupStability: number;
    coupMilitaryApproval: number;
    coupMilitaryPower: number;
    /** Yearly chance of a lone-assassin attack: base x (1 + perUnrest x max(0, 0.5 - stability)). */
    assassinBase: number;
    assassinPerUnrest: number;
    /** Stability lost when a leader dies suddenly (assassination, coup is separate). */
    assassinationStability: number;
    /** Share of the old leader's traits an heir keeps in a monarchy. */
    heirTraitShare: number;
  };
  /** PLACEHOLDER nuclear weapons (data/balance.json "nuclear"; see docs/nuclear.md). */
  debt: {
    rate: Record<CreditRating, number>;
    /** Most the nation may owe, in years of revenue, per rating. */
    limitYears: Record<CreditRating, number>;
    /** Debt-to-revenue ratios below which the rating is A, B, C (else D). */
    ratioA: number;
    ratioB: number;
    ratioC: number;
    minStabilityA: number;
    defaultMissedYears: number;
    /** Years of unpaid interest before the debt-crisis event fires. */
    warnMissedYears: number;
    /** Share of the debt a bailout lender takes over, and the tax rise from austerity. */
    bailoutShare: number;
    bailoutMinTrust: number;
    bailoutMinOpinion: number;
    austerityTax: number;
    /** Share of the debt written off in a default. */
    haircut: number;
    closedYears: number;
    trustLoss: number;
    opinionLoss: number;
    betrayal: number;
    stabilityShock: number;
    ai: { borrowChunk: number; thinCash: number; comfortCash: number; keepCash: number };
  };
  nuclear: {
    programmeCost: number;
    yearsToBuild: number;
    moneyPerYearShare: number;
    uraniumPerYear: number;
    uraniumReserve: number;
    warheadsPerYear: number;
    maxWarheads: number;
    cooldownDays: number;
    reliability: { bomber: number; missile: number; submarine: number };
    airDefence: number;
    missileDefence: number;
    failedStrikeShare: number;
    devastationDecayPerYear: number;
    casualtyShare: number;
    forceLossShare: number;
    targetStability: number;
    targetWarSupport: number;
    userStability: number;
    userWarSupport: number;
    userApproval: number;
    outrageOpinion: number;
    outrageTrust: number;
    testOpinion: number;
    revealPerYearPerKnowledge: number;
    deterrence: number;
    umbrella: number;
    aiLaunchLosing: number;
    aiLaunchBase: number;
  };
  /** PLACEHOLDER generals (data/balance.json "generals"; see docs/generals.md). */
  generals: {
    count: number;
    startAgeMin: number;
    startAgeMax: number;
    newAgeMin: number;
    newAgeMax: number;
    retireFromAge: number;
    retirePerYear: number;
    replenishPerYear: number;
    skillEffect: number;
    traitEffect: number;
    logisticianEffect: number;
    victoryPopularity: number;
    defeatPopularity: number;
    popularityDecayPerYear: number;
    winRatio: number;
    defeatKillChance: number;
    defeatSackChance: number;
    coupPerRisk: number;
    commandRiskFactor: number;
    coupLeaderMinRisk: number;
    warSupportPerPopularity: number;
    fireCost: number;
    fireApproval: number;
    aiRiskWeight: number;
    aiRiskThreshold: number;
  };
  /** PLACEHOLDER opposition play (data/balance.json "opposition"; see docs/opposition.md). */
  opposition: {
    startSupport: number;
    startCapital: number;
    capitalPerYear: number;
    capitalCap: number;
    /** Share of the gap between support and the government's disapproval closed each year. */
    driftPerYear: number;
    campaignCost: number;
    campaignGain: number;
    /** Event templates that count as a real scandal to expose. */
    scandalTemplates: string[];
    exposeCostReal: number;
    exposeCostFalse: number;
    exposeGainReal: number;
    exposeGainFalse: number;
    exposeApprovalReal: number;
    exposeApprovalFalse: number;
    /** Chance a false accusation backfires: support is lost now and again a year later. */
    falseBackfireChance: number;
    backfireLoss: number;
    exposeCooldownYears: number;
    opposeCost: number;
    opposeGain: number;
    opposeApproval: number;
    /** Only a law changed within this many years can be opposed. */
    opposeWindowYears: number;
    dealCost: number;
    maxDeals: number;
    dealBonus: number;
    confidenceCost: number;
    confidenceCooldownYears: number;
    confidenceFailLoss: number;
    /** Election win chance: baseChance + winSlope x (support - (1 - mandate)) - incumbentEdge x max(0, mandate - 0.5) + dealBonus per deal. */
    incumbentEdge: number;
    /** Win chance of an undisturbed opposition against an average government. */
    baseChance: number;
    winSlope: number;
    winMin: number;
    winMax: number;
    /** Share of support lost after an election defeat. */
    defeatLoss: number;
  };
  ministers: {
    /** Max fractional swing (at skill 0 or 1) of the finance, defence and industry effects. */
    skillEffect: number;
    /** Max stability-target swing from the interior minister. */
    interiorStability: number;
    /** Max deal tension-limit swing from the foreign ministers (mean of both nations). */
    foreignDealTension: number;
    /** Approval-target bonus for the faction a serving minister is tied to. */
    factionApproval: number;
    /** Political capital to replace a minister. */
    changeCost: number;
    /** Approval lost at once by the dismissed minister's faction. */
    dismissFactionAnger: number;
    /** Yearly resignation chance at ambition 1 and loyalty 0. */
    resignRatePerYear: number;
  };
  cultures: {
    unrestBase: number;
    unrestPerKin: number;
    unrestPerInstability: number;
    unrestAdjustRate: number;
    stabilityPerUnrest: number;
    claimTensionPerYear: number;
    dealTensionBonus: number;
  };
  interactions: {
    tensionNoise: number;
    tensionMean: number;
    tensionReversion: number;
    tensionPerMilitaryRatio: number;
    tensionPerAggression: number;
    embargoTensionPerYear: number;
    dealTensionReliefPerYear: number;
    dealBreakTension: number;
  };
  market: {
    basePrice: Record<
      'food' | 'timber' | 'ore' | 'fuel' | 'goods' | 'uranium' | 'rareMetals',
      number
    >;
    minPriceFactor: number;
    maxPriceFactor: number;
    priceSpeedPerYear: number;
    priceReversionPerYear: number;
    tradeSpeedPerYear: number;
    bufferYears: number;
    sellAboveBuffers: number;
    noDealShare: number;
    tensionPenalty: number;
    landShipping: number;
    seaBaseShipping: number;
    seaShippingPerWidth: number;
    seaMaxShipping: number;
    /** Distance (map widths) at which sea trade share bottoms out and arms-race tension fades. */
    farDistance: number;
    minSeaShare: number;
    /** Share of one tick's income a buyer may spend before it arrives. */
    incomeAdvance: number;
    /** A buyer's net import spending per year is capped at this share of its revenue plus its export earnings. */
    importBudgetShare: number;
    /** Years of revenue a buyer keeps in the treasury instead of spending it on imports. */
    cashFloorYears: number;
    creditLimitYears: number;
    creditMinTrust: number;
    creditMinOpinion: number;
    interestPerYear: number;
    repayPerYear: number;
    defaultMissedYears: number;
    defaultTrustLoss: number;
    defaultOpinionLoss: number;
    defaultBetrayal: number;
    maxTariff: number;
    tariffCost: number;
    tariffVolumeLoss: number;
    tariffOpinionPerYear: number;
    transitShare: number;
    transitCut: number;
    dealCost: number;
    embargoCost: number;
    dealMaxTension: number;
    dependenceSmoothingPerYear: number;
  };
  war: WarBalance;
  ai: {
    budgetStep: number;
    /** The AI moves its total spending (share of revenue) in steps of this, never below budgetMinTotal. */
    budgetLevelStep: number;
    budgetMinTotal: number;
    taxStep: number;
    noise: number;
    recentDecisionsKept: number;
  };
}

export type LawCategoryId =
  | 'economy'
  | 'labour'
  | 'civilRights'
  | 'pressFreedom'
  | 'conscription'
  | 'welfare'
  | 'education'
  | 'elections'
  | 'executive'
  | 'courts'
  | 'security';

/** The constitution laws: who may change the rules, and how the state treats its opponents. */
export type ConstitutionLawId = 'elections' | 'executive' | 'courts' | 'security';

/** What a law level does once fully phased in (fractions added to 1, or added directly). */
export interface LawEffectsDef {
  output?: number;
  revenue?: number;
  manpower?: number;
  welfare?: number;
  research?: number;
  stability?: number;
  unrestSuppression?: number;
  /** Political capital per year (repression and rule by decree are cheap ways to govern). */
  politicalCapital?: number;
  /** Fraction added to the yearly coup risk (negative: harder to unseat the ruler). */
  coupRisk?: number;
}

export interface LawLevelDef {
  label: string;
  text: string;
  /** Political capital to enact a change to this level. */
  cost: number;
  effects: LawEffectsDef;
  /** How each faction feels about this level, -1..1. */
  stance: Record<FactionId, number>;
}

export interface LawCategoryDef {
  id: LawCategoryId;
  label: string;
  /** 'constitution' laws need a supermajority in a democracy and feed the authoritarianism meter. */
  group?: 'constitution';
  /** Three levels, 0 to 2. */
  levels: readonly LawLevelDef[];
}

export interface LawsContent {
  categories: readonly LawCategoryDef[];
  /** Start levels by government type; anything not listed starts at level 1. */
  startLevels: Partial<Record<GovernmentType, Partial<Record<LawCategoryId, number>>>>;
}

export interface EventConditions {
  stabilityBelow?: number;
  stabilityAbove?: number;
  foodBelow?: number;
  foodAbove?: number;
  atWar?: boolean;
  workersApprovalBelow?: number;
  militaryApprovalBelow?: number;
  unrestAbove?: number;
  /** Law category at or below a level. */
  lawAtMost?: Partial<Record<LawCategoryId, number>>;
  /** The nation knows this tech. */
  tech?: string;
  /** The nation has a nuclear programme or arsenal. */
  nuclearProgramme?: boolean;
}

export type DebtMeasure = 'austerity' | 'bailout' | 'repudiate' | 'default';

export interface EventEffects {
  /** One-off changes. */
  stability?: number;
  warSupport?: number;
  politicalCapital?: number;
  /** Times the nation's annual revenue, added to the treasury (negative = cost). */
  treasuryYears?: number;
  /** Fractions of population or civilian industry (negative = loss). */
  population?: number;
  civilianIndustry?: number;
  /** Approval change per faction; `minister` is the target minister's faction, `all` every faction. */
  approval?: Partial<Record<FactionId | 'minister' | 'all', number>>;
  /** Contaminate a random province of the nation (devastation raised to at least this). */
  contaminate?: number;
  /** Years of rule the leader is spared in the eyes of the public (eases incumbency fatigue). */
  fatigue?: number;
  /** Added to the parliamentary mandate (an election campaign). */
  mandate?: number;
  /** Replace the target minister at no political capital cost. */
  fireMinister?: boolean;
  /** Debt-crisis measures (see systems/debt.ts). */
  debt?: DebtMeasure;
  /** A temporary modifier on output and stability target. */
  modifier?: { label: string; years: number; output?: number; stability?: number };
  /** Follow-up events: each fires with `chance` after `delayYears`. */
  schedule?: { event: string; delayYears: number; chance: number }[];
}

export interface EventOptionDef {
  id: string;
  label: string;
  text: string;
  /** Political capital. */
  cost: number;
  effects: EventEffects;
  /** Taken when nobody resolves the event in time. */
  default?: boolean;
  /** Needs a willing bailout lender before it can be chosen. */
  requires?: 'lender';
}

export interface EventTemplate {
  id: string;
  title: string;
  text: string;
  /** Major events auto-pause and pop up for the player. */
  severity: 'major' | 'minor';
  chancePerYear: number;
  cooldownYears: number;
  when: EventConditions;
  /** Picks a minister the event is about. */
  target?: { ministry: Ministry | 'random' };
  options: EventOptionDef[];
}

/** A decree or campaign the head of government can issue (data/decrees.json). */
export interface DecreeDef {
  id: string;
  name: string;
  text: string;
  /** Political capital. */
  cost: number;
  costByGovernment?: Partial<Record<GovernmentType, number>>;
  /** Share of the nation's yearly revenue paid at once. */
  money?: number;
  cooldownYears: number;
  /** Only these governments can issue it (default: all). */
  governments?: GovernmentType[];
  effects: EventEffects;
}

export interface DecreesContent {
  decrees: readonly DecreeDef[];
}

export interface EventsContent {
  templates: readonly EventTemplate[];
}

export type TreatyKind = 'nonAggression' | 'guarantee' | 'defensive' | 'alliance';

export interface TreatyDef {
  id: TreatyKind;
  label: string;
  text: string;
  cost: number;
  acceptScore: number;
  minOpinion: number;
  tensionRelief: number;
  /** Higher ranks replace lower ones. */
  rank: number;
  stance: Record<FactionId, number>;
}

export interface TreatiesContent {
  kinds: readonly TreatyDef[];
}

export interface IdeologyDef {
  id: string;
  name: string;
  /** Hex colour as a string for the map mode, e.g. "0x4f7fb5". */
  color: string;
  eraWeights: Record<string, number>;
  governmentWeights: Record<GovernmentType, number>;
  close: string[];
  opposed: string[];
}

export interface Content {
  ideologies: readonly IdeologyDef[];
  newspaper: NewspaperContent;
  intel: IntelContent;
  treaties: TreatiesContent;
  events: EventsContent;
  decrees: DecreesContent;
  laws: LawsContent;
  factions: readonly FactionDef[];
  governments: Readonly<Record<GovernmentType, GovernmentDef>>;
  titles: readonly TitlePreset[];
  eras: readonly EraDef[];
  /** Techs in file order; within a branch each tech needs the one before it. */
  techs: readonly TechDef[];
  units: readonly UnitDef[];
  balance: Balance;
}
