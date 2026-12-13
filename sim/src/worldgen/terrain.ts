import { clamp01 } from '../core/math';
import type { Rng } from '../core/rng';
import { labelComponents } from './grid';
import type { Dims } from './grid';
import { fbm } from './noise';
import type { WorldgenParams } from './params';

export interface Terrain {
  dims: Dims;
  /** Land flag per cell. */
  land: boolean[];
  /** Elevation above sea level, 0..1 for land and 0 for water. */
  elevation: number[];
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Grid size for a target province count, keeping the configured aspect ratio. */
export function gridDims(provinces: number, landRatio: number, p: WorldgenParams): Dims {
  const area = (provinces * p.grid.cellsPerProvince) / landRatio;
  const width = Math.max(p.grid.minWidth, Math.round(Math.sqrt(area * p.grid.aspect)));
  return { width, height: Math.round(width / p.grid.aspect) };
}

/**
 * Heightmap from continent blobs plus fractal noise, then a sea level chosen so that the
 * requested share of cells is land. Tiny islands are sunk.
 */
export function generateTerrain(
  dims: Dims,
  rng: Rng,
  salt: number,
  landRatio: number,
  continents: number,
  p: WorldgenParams,
): Terrain {
  const { width, height } = dims;
  const t = p.terrain;

  // Continent centres, kept apart from each other and from the edges.
  const centres: { x: number; y: number; r: number }[] = [];
  for (let attempt = 0; centres.length < continents && attempt < 200; attempt++) {
    const x = rng.range(0.18, 0.82);
    const y = rng.range(0.22, 0.78);
    const r = rng.range(0.2, 0.34);
    const apart = centres.every((c) => {
      const dx = (c.x - x) * p.grid.aspect;
      const dy = c.y - y;
      return Math.sqrt(dx * dx + dy * dy) > (c.r + r) * 0.9;
    });
    if (apart) centres.push({ x, y, r });
  }

  const heights: number[] = new Array<number>(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let u = x / width;
      let v = y / height;
      // Domain warp makes coastlines irregular.
      u += (fbm(u * 3, v * 3, salt + 11, 3) - 0.5) * 2 * t.warpStrength;
      v += (fbm(u * 3 + 7, v * 3 + 7, salt + 13, 3) - 0.5) * 2 * t.warpStrength;
      let mask = 0;
      for (const c of centres) {
        const dx = (u - c.x) * p.grid.aspect;
        const dy = v - c.y;
        const d = Math.sqrt(dx * dx + dy * dy) / c.r;
        mask = Math.max(mask, smooth(clamp01(1 - d)));
      }
      const noise = fbm(u * t.noiseScale * p.grid.aspect, v * t.noiseScale, salt, t.noiseOctaves);
      const edge = smooth(
        clamp01(Math.min(x / width, 1 - x / width, y / height, 1 - y / height) / t.edgeFade),
      );
      // Ridged noise (1 - |2n - 1|) draws mountain chains instead of round hills.
      const ridge =
        1 -
        Math.abs(
          2 * fbm(u * t.noiseScale * 0.8 * p.grid.aspect, v * t.noiseScale * 0.8, salt + 17, 4) - 1,
        );
      heights[y * width + x] =
        (t.maskWeight * mask + t.noiseWeight * noise + t.ridgeWeight * ridge * mask) * edge;
    }
  }

  // Sea level at the quantile that gives the requested land ratio.
  const sorted = [...heights].sort((a, b) => a - b);
  const sea = sorted[
    Math.min(sorted.length - 1, Math.floor((1 - landRatio) * sorted.length))
  ] as number;

  let land = heights.map((h) => h > sea);
  // Sink islands too small to hold a province.
  const comps = labelComponents(land, dims);
  land = land.map(
    (isLand, i) => isLand && (comps.sizes[comps.labels[i] as number] as number) >= t.minIslandCells,
  );

  // Elevation is the rank among land cells (0..1), so mountain share does not depend on the
  // single highest peak.
  const landHeights = heights.filter((_, i) => land[i]).sort((a, b) => a - b);
  const elevation = heights.map((h, i) => {
    if (!land[i]) return 0;
    let lo = 0;
    let hi = landHeights.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((landHeights[mid] as number) < h) lo = mid + 1;
      else hi = mid;
    }
    return clamp01(lo / Math.max(1, landHeights.length - 1));
  });
  return { dims, land, elevation };
}
