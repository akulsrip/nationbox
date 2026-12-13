import worldgenJson from '../../../data/worldgen.json' with { type: 'json' };
import biomesJson from '../../../data/biomes.json' with { type: 'json' };

export interface WorldgenParams {
  defaults: {
    nations: number;
    provincesPerNation: number;
    provinces: number;
    landRatio: number;
    continents: number;
  };
  grid: { cellsPerProvince: number; aspect: number; minWidth: number };
  terrain: {
    maskWeight: number;
    noiseWeight: number;
    ridgeWeight: number;
    noiseOctaves: number;
    noiseScale: number;
    warpStrength: number;
    edgeFade: number;
    minIslandCells: number;
    hillElevation: number;
    mountainElevation: number;
  };
  climate: {
    temperatureLatitude: number;
    temperatureElevation: number;
    rainfallDistanceCells: number;
    rainfallNoise: number;
  };
  cities: {
    spacingFactor: number;
    spacingRelax: number;
    maxAttempts: number;
    coastBonus: number;
    noiseWeight: number;
  };
  provinces: { mountainCostPenalty: number; jitter: number; minCells: number; strait: number };
  population: {
    baseDensity: number;
    densityPerFood: number;
    cityBase: number;
    cityPerScoreSquared: number;
  };
  resources: {
    reserveScale: number;
    yieldScale: number;
    oreThreshold: number;
    fuelThreshold: number;
    /** PLACEHOLDER clustering of food and timber (see worldgen/resources.ts). */
    clustering: {
      scale: number;
      /** Share of the biome yield that even the poorest land keeps. */
      floor: number;
      /** Noise value at the middle of the rich/poor transition, and its half-width. */
      centre: number;
      width: number;
    };
  };
  cultures: { count: number; seaSpreadCost: number; spreadJitter: number; nameAttempts: number };
  nations: {
    minProvinces: number;
    capitalSpacingHops: number;
    attempts: number;
    greatShare: number;
    minorShare: number;
    weights: Record<'great' | 'medium' | 'minor', [number, number]>;
    enclosureWeight: number;
    populationWeight: number;
  };
  validation: { landRatioTolerance: number; minProvinceShare: number; maxAttempts: number };
}

export interface BiomeDef {
  id: string;
  name: string;
  fertility: number;
  timber: number;
  water?: boolean;
  minTemp?: number;
  maxTemp?: number;
  minRain?: number;
  maxRain?: number;
  minElevation?: number;
}

export const worldgenParams = worldgenJson as unknown as WorldgenParams;
export const biomeDefs = biomesJson.biomes as BiomeDef[];
