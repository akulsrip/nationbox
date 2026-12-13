/** Shapes of the JSON content in data/. */

export type FactionId = 'military' | 'business' | 'workers' | 'ideological' | 'regional';
export type GovernmentType = 'democracy' | 'authoritarian';

/** Inputs a faction's approval can depend on (all roughly 0..1). See systems/factions.ts. */
export type ApprovalDriver =
  | 'militaryShare'
  | 'welfareShare'
  | 'infrastructureShare'
  | 'taxRate'
  | 'welfareEffect'
  | 'tension'
  | 'stability'
  | 'conscription';

export interface FactionDef {
  id: FactionId;
  name: string;
  basePower: number;
  approval: { base: number } & Partial<Record<ApprovalDriver, number>>;
}

export interface GovernmentDef {
  id: GovernmentType;
  name: string;
  politicalCapitalPerYear: { base: number; perStability: number };
  stabilityModifier: number;
}

export interface Balance {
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
    reserveDrawdown: number;
    savingsShare: number;
    welfareReferencePerMillion: number;
    populationGrowth: number;
    populationGrowthPerStability: number;
    minTaxRate: number;
    maxTaxRate: number;
  };
  politics: {
    maxPoliticalCapital: number;
    budgetChangeCost: number;
    taxChangeCost: number;
    stabilityBase: number;
    stabilityPerFactionSatisfaction: number;
    stabilityPerWelfareEffect: number;
    stabilityTaxThreshold: number;
    stabilityPerExcessTax: number;
    stabilityPerTension: number;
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
  interactions: {
    tensionNoise: number;
    tensionMean: number;
    tensionReversion: number;
    tensionPerMilitaryRatio: number;
    tensionPerAggression: number;
    tradeIntensity: number;
    tradeGain: number;
  };
  ai: {
    budgetStep: number;
    taxStep: number;
    noise: number;
    recentDecisionsKept: number;
  };
}

export interface Content {
  factions: readonly FactionDef[];
  governments: Readonly<Record<GovernmentType, GovernmentDef>>;
  balance: Balance;
}
