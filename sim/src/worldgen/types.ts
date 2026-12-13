/** Output of world generation: a static map made of provinces on a raster of cells. */

export type ResourceId = 'food' | 'timber' | 'ore' | 'fuel' | 'uranium' | 'rareMetals';
export const RESOURCE_IDS: readonly ResourceId[] = [
  'food',
  'timber',
  'ore',
  'fuel',
  'uranium',
  'rareMetals',
];

/** Renewable resources are a yearly yield; finite ones are a depleting reserve. */
export type ResourceAmounts = Record<ResourceId, number>;

export interface Province {
  /** Index into WorldMap.provinces, also the value stored in cellProvince. */
  id: number;
  /** PLACEHOLDER until cultures and name generation exist. */
  name: string;
  /** Connected landmass (island or continent) this province sits on. */
  landmass: number;
  cells: number;
  /** Centre of mass in cell coordinates. */
  centre: { x: number; y: number };
  city: { x: number; y: number };
  /** Millions of people. */
  population: number;
  coastal: boolean;
  /** Mean elevation, 0..1. */
  elevation: number;
  /** Biome id with the most cells. */
  biome: string;
  /** Renewable yield per year and finite reserves; see ResourceAmounts. */
  resources: ResourceAmounts;
  /** Land neighbours with the length of the shared border in cell edges, sorted by id. */
  neighbours: { id: number; border: number }[];
  /** Provinces on other landmasses within strait range, sorted by id. */
  seaLinks: number[];
}

export interface WorldMap {
  width: number;
  height: number;
  /** Province index per cell (row-major), or -1 for water. */
  cellProvince: number[];
  /** Elevation per cell in thousandths (0..1000); water is 0. */
  elevation: number[];
  /** Index into `biomes` per cell. */
  biome: number[];
  biomes: string[];
  provinces: Province[];
  landmasses: number;
  meta: { seed: number; attempt: number; requestedProvinces: number };
}

export interface WorldGenOptions {
  seed: number;
  /** Target number of provinces (the result may differ slightly). */
  provinces?: number;
  landRatio?: number;
  continents?: number;
}
