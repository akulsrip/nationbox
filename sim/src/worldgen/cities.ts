import { clamp01 } from '../core/math';
import { labelComponents, neighbours4 } from './grid';
import { fbm } from './noise';
import type { WorldgenParams } from './params';
import type { Terrain } from './terrain';
import type { ResourceFields } from './resources';

export interface City {
  cell: number;
  /** Suitability 0..1; drives city size and how closely other cities may sit. */
  score: number;
}

/** Is this a land cell with at least one water neighbour? */
export function coastMask(terrain: Terrain): boolean[] {
  const nb = [0, 0, 0, 0];
  return terrain.land.map((isLand, i) => {
    if (!isLand) return false;
    const n = neighbours4(i, terrain.dims, nb);
    for (let k = 0; k < n; k++) if (!terrain.land[nb[k] as number]) return true;
    return false;
  });
}

/**
 * Place one city per province-to-be on the best land (fertile, coastal), spaced further apart on
 * poor land than on rich land, so rich regions end up with small provinces (brief step 6). Every
 * landmass gets at least one city.
 */
export function placeCities(
  terrain: Terrain,
  fields: ResourceFields,
  target: number,
  salt: number,
  p: WorldgenParams,
): City[] {
  const { width } = terrain.dims;
  const coast = coastMask(terrain);
  const raw: number[] = new Array<number>(terrain.land.length).fill(-1);
  let best = 1e-9;
  for (let i = 0; i < raw.length; i++) {
    if (!terrain.land[i]) continue;
    const x = i % width;
    const y = (i - x) / width;
    const e = terrain.elevation[i] as number;
    const s =
      0.7 * (fields.food[i] as number) +
      (coast[i] ? p.cities.coastBonus : 0) +
      p.cities.noiseWeight * fbm(x / 8, y / 8, salt + 71, 3) -
      0.4 * Math.max(0, e - 0.5);
    raw[i] = Math.max(0, s);
    best = Math.max(best, raw[i] as number);
  }
  const score = raw.map((s) => (s < 0 ? -1 : clamp01(s / best)));

  const candidates: number[] = [];
  for (let i = 0; i < score.length; i++) if ((score[i] as number) >= 0) candidates.push(i);
  candidates.sort((a, b) => (score[b] as number) - (score[a] as number) || a - b);

  let spacing = p.cities.spacingFactor * Math.sqrt(candidates.length / Math.max(1, target));
  let cities: City[] = [];
  for (let attempt = 0; attempt < p.cities.maxAttempts; attempt++) {
    cities = [];
    for (const cell of candidates) {
      const s = score[cell] as number;
      const radius = spacing * (1.4 - s);
      const x = cell % width;
      const y = (cell - x) / width;
      let ok = true;
      for (const c of cities) {
        const cx = c.cell % width;
        const cy = (c.cell - cx) / width;
        const dx = cx - x;
        const dy = cy - y;
        const need = Math.max(radius, spacing * (1.4 - c.score)) * 0.5 + radius * 0.5;
        if (dx * dx + dy * dy < need * need) {
          ok = false;
          break;
        }
      }
      if (ok) {
        cities.push({ cell, score: s });
        if (cities.length >= target) break;
      }
    }
    if (cities.length >= target) break;
    spacing *= p.cities.spacingRelax;
  }

  // Make sure every landmass has a city.
  const comps = labelComponents(terrain.land, terrain.dims);
  const has = new Set(cities.map((c) => comps.labels[c.cell] as number));
  for (const cell of candidates) {
    const label = comps.labels[cell] as number;
    if (!has.has(label)) {
      has.add(label);
      cities.push({ cell, score: score[cell] as number });
    }
  }
  return cities;
}
