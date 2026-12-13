import { Rng } from '../core/rng';
import { placeCities } from './cities';
import { generateClimate } from './climate';
import { generateCultures } from './cultures';
import { buildSeaRoutes } from './seaRoutes';
import { buildProvinces } from './provinces';
import { biomeDefs, worldgenParams } from './params';
import type { WorldgenParams } from './params';
import { generateResources } from './resources';
import { generateTerrain, gridDims } from './terrain';
import { validateWorld } from './validate';
import type { WorldGenOptions, WorldMap } from './types';

export interface WorldGenResult {
  map: WorldMap;
  /** Problems found on rejected attempts, for diagnostics. */
  rejected: string[][];
}

function attemptWorld(
  options: Required<WorldGenOptions>,
  attempt: number,
  p: WorldgenParams,
): WorldMap {
  const { seed } = options;
  // Each stage gets its own stream, so changing one stage does not reshuffle the others.
  const stage = (name: string): Rng => Rng.fromSeed('worldgen', seed, attempt, name);
  // Noise salts: integers derived from the same seed for the hash-based noise.
  const salt = stage('noise').nextU32() & 0xffff;

  const dims = gridDims(options.provinces, options.landRatio, p);
  const terrain = generateTerrain(
    dims,
    stage('terrain'),
    salt,
    options.landRatio,
    options.continents,
    p,
  );
  const climate = generateClimate(terrain, salt, biomeDefs, p);
  const fields = generateResources(terrain, climate.biome, biomeDefs, salt, p);
  const cities = placeCities(terrain, fields, options.provinces, salt, p);
  const built = buildProvinces(
    terrain,
    climate.biome,
    biomeDefs,
    fields,
    cities,
    stage('provinces'),
    p,
  );

  buildSeaRoutes(built.cellProvince, dims.width, dims.height, built.provinces);
  const cultures = generateCultures(built.provinces, stage('cultures'), p);

  return {
    width: dims.width,
    height: dims.height,
    cellProvince: built.cellProvince,
    elevation: terrain.elevation.map((e) => Math.round(e * 1000)),
    biome: climate.biome,
    biomes: biomeDefs.map((b) => b.id),
    provinces: built.provinces,
    landmasses: built.landmasses,
    cultures,
    meta: { seed, attempt, requestedProvinces: options.provinces },
  };
}

/**
 * Generate a province-graph world from a seed. Deterministic: the same options always give the
 * same map. Broken worlds are rejected by validation and regenerated from the next derived attempt.
 */
export function generateWorld(options: WorldGenOptions): WorldGenResult {
  const p = worldgenParams;
  const full: Required<WorldGenOptions> = {
    seed: options.seed,
    provinces: options.provinces ?? p.defaults.provinces,
    landRatio: options.landRatio ?? p.defaults.landRatio,
    continents: options.continents ?? p.defaults.continents,
  };
  if (!Number.isInteger(full.provinces) || full.provinces < 6) {
    throw new Error('A world needs at least 6 provinces');
  }
  const rejected: string[][] = [];
  for (let attempt = 0; attempt < p.validation.maxAttempts; attempt++) {
    const map = attemptWorld(full, attempt, p);
    const problems = validateWorld(map, full.landRatio, p);
    if (problems.length === 0) return { map, rejected };
    rejected.push(problems);
  }
  throw new Error(
    `World generation failed validation ${p.validation.maxAttempts} times for seed ${full.seed}: ${rejected
      .map((r) => r.slice(0, 2).join('; '))
      .join(' | ')}`,
  );
}
