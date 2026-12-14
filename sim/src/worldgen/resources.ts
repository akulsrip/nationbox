import { clamp01 } from '../core/math';
import { fbm } from './noise';
import type { BiomeDef, WorldgenParams } from './params';
import type { Terrain } from './terrain';
import type { ResourceId } from './types';

/** Per-cell resource richness, roughly 0..1. Finite ones are clustered into deposits. */
export type ResourceFields = Record<ResourceId, number[]>;

const smooth = (t: number): number => t * t * (3 - 2 * t);
const band = (v: number, lo: number, hi: number): number => smooth(clamp01((v - lo) / (hi - lo)));

/**
 * Sharpen noise into sparse, rich blobs: nothing below `threshold`, rising steeply above it.
 * Ore and fuel use large-scale noise so deposits form a few big belts and fields.
 */
/** Smooth step from floor (poor land) to 1 (rich land) around the cluster centre. */
function cluster(noise: number, c: { floor: number; centre: number; width: number }): number {
  const t = clamp01((noise - (c.centre - c.width)) / (2 * c.width));
  return c.floor + (1 - c.floor) * t * t * (3 - 2 * t);
}

function deposit(noise: number, threshold: number): number {
  const t = clamp01((noise - threshold) / (1 - threshold));
  return t * t * t;
}

/**
 * PLACEHOLDER placement rules from the brief: forests where it is wet and temperate, ore in hills
 * and mountains, fuel in low basins, fertile farmland on good land. Deliberately uneven: deposits
 * come from thresholded noise, so some regions are rich and many have nothing.
 */
export function generateResources(
  terrain: Terrain,
  biome: readonly number[],
  defs: readonly BiomeDef[],
  salt: number,
  p: WorldgenParams,
): ResourceFields {
  const { width, height } = terrain.dims;
  const n = width * height;
  const fields: ResourceFields = {
    food: new Array<number>(n).fill(0),
    timber: new Array<number>(n).fill(0),
    ore: new Array<number>(n).fill(0),
    fuel: new Array<number>(n).fill(0),
    uranium: new Array<number>(n).fill(0),
    rareMetals: new Array<number>(n).fill(0),
  };
  const k = p.resources.clustering;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!terrain.land[i]) continue;
      const def = defs[biome[i] as number] as BiomeDef;
      const e = terrain.elevation[i] as number;
      const hilly = band(e, p.terrain.hillElevation - 0.15, p.terrain.mountainElevation);
      const low = 1 - band(e, 0.1, 0.4);
      fields.food[i] = def.fertility * cluster(fbm(x / k.scale, y / k.scale, salt + 41, 3), k);
      fields.timber[i] = def.timber * cluster(fbm(x / k.scale, y / k.scale, salt + 43, 3), k);
      fields.ore[i] = hilly * deposit(fbm(x / 16, y / 16, salt + 47, 3), p.resources.oreThreshold);
      fields.fuel[i] =
        low *
        deposit(fbm(x / 20, y / 20, salt + 53, 3), p.resources.fuelThreshold) *
        (def.id === 'ice' ? 0 : 1);
      fields.uranium[i] = hilly * deposit(fbm(x / 5, y / 5, salt + 59, 3), 0.68);
      fields.rareMetals[i] = band(e, 0.3, 0.8) * deposit(fbm(x / 5, y / 5, salt + 61, 3), 0.7);
    }
  }
  return fields;
}
