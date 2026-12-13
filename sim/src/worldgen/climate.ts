import { clamp01 } from '../core/math';
import { distanceFrom } from './grid';
import { fbm } from './noise';
import type { BiomeDef, WorldgenParams } from './params';
import type { Terrain } from './terrain';

export interface Climate {
  temperature: number[];
  rainfall: number[];
  /** Index into the biome table, per cell. */
  biome: number[];
}

/** First biome whose rules match the cell. The table in data/biomes.json is ordered. */
export function pickBiome(
  defs: readonly BiomeDef[],
  temp: number,
  rain: number,
  elevation: number,
): number {
  for (let i = 0; i < defs.length; i++) {
    const b = defs[i] as BiomeDef;
    if (b.water) continue;
    if (b.minElevation !== undefined && elevation < b.minElevation) continue;
    if (b.minTemp !== undefined && temp < b.minTemp) continue;
    if (b.maxTemp !== undefined && temp > b.maxTemp) continue;
    if (b.minRain !== undefined && rain < b.minRain) continue;
    if (b.maxRain !== undefined && rain > b.maxRain) continue;
    return i;
  }
  return defs.findIndex((b) => !b.water);
}

/**
 * Temperature from latitude and elevation, rainfall from distance to the sea plus noise,
 * biomes from both. PLACEHOLDER climate: no wind, rain shadows or rivers yet.
 */
export function generateClimate(
  terrain: Terrain,
  salt: number,
  defs: readonly BiomeDef[],
  p: WorldgenParams,
): Climate {
  const { width, height } = terrain.dims;
  const c = p.climate;
  const distSea = distanceFrom(
    terrain.land.map((isLand) => !isLand),
    terrain.dims,
  );
  const maxDist = Math.max(1, c.rainfallDistanceCells * Math.max(width, height));
  const waterIndex = defs.findIndex((b) => b.water);

  const temperature: number[] = [];
  const rainfall: number[] = [];
  const biome: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const lat = Math.abs((y / height - 0.5) * 2);
      const e = terrain.elevation[i] as number;
      const temp = clamp01(
        1 -
          c.temperatureLatitude * lat -
          c.temperatureElevation * e +
          (fbm(x / 20, y / 20, salt + 31, 3) - 0.5) * 0.12,
      );
      const inland = clamp01(((distSea[i] as number) - 1) / maxDist);
      const rain = clamp01(
        0.4 * (1 - inland) + c.rainfallNoise * fbm(x / 14, y / 14, salt + 37, 4) + 0.15 * temp,
      );
      temperature.push(temp);
      rainfall.push(rain);
      biome.push(terrain.land[i] ? pickBiome(defs, temp, rain, e) : waterIndex);
    }
  }
  return { temperature, rainfall, biome };
}
