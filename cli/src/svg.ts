import type { WorldMap } from '@nationbox/sim';

export type ColourMode = 'biome' | 'province';

/** Muted, printed-map palette (placeholder look; the real map style comes with the front end). */
const BIOME_COLOURS: Record<string, string> = {
  ocean: '#cfdde0',
  mountain: '#a89c8a',
  ice: '#f2f4f4',
  tundra: '#d9dccb',
  taiga: '#a9bd9a',
  steppe: '#d8d29f',
  desert: '#e8d8a8',
  rainforest: '#7fa77a',
  savanna: '#cfc47e',
  forest: '#9db98a',
  grassland: '#c4d39a',
};

/** Deterministic pastel per province, spread by the golden angle. */
function provinceColour(id: number): string {
  const hue = (id * 137.508) % 360;
  const light = 78 + ((id * 7) % 3) * 4;
  return `hsl(${hue.toFixed(0)} 38% ${light}%)`;
}

const SCALE = 6;

/** Render the map as an SVG string: filled cell runs, province borders, coast and cities. */
export function renderSvg(map: WorldMap, mode: ColourMode): string {
  const { width, height, cellProvince, biome, biomes, provinces } = map;
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width * SCALE} ${height * SCALE}" width="${width * SCALE}" height="${height * SCALE}">`,
    `<rect width="100%" height="100%" fill="${BIOME_COLOURS['ocean']}"/>`,
  );

  const colourOf = (i: number): string => {
    const p = cellProvince[i] as number;
    if (p < 0) return BIOME_COLOURS['ocean'] as string;
    return mode === 'province'
      ? provinceColour(p)
      : (BIOME_COLOURS[biomes[biome[i] as number] as string] ?? '#cccccc');
  };

  // Fill: horizontal runs of equal colour on land.
  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      const i = y * width + x;
      if ((cellProvince[i] as number) < 0) {
        x++;
        continue;
      }
      const colour = colourOf(i);
      let end = x + 1;
      while (
        end < width &&
        (cellProvince[y * width + end] as number) >= 0 &&
        colourOf(y * width + end) === colour
      )
        end++;
      out.push(
        `<rect x="${x * SCALE}" y="${y * SCALE}" width="${(end - x) * SCALE}" height="${SCALE}" fill="${colour}"/>`,
      );
      x = end;
    }
  }

  // Borders: merged runs of cell edges between different provinces; coast is drawn heavier.
  const edge = (a: number, b: number): 0 | 1 | 2 => (a === b ? 0 : a >= 0 && b >= 0 ? 1 : 2);
  const border: string[] = [];
  const coast: string[] = [];
  for (let y = 0; y <= height; y++) {
    let runKind = 0;
    let runStart = 0;
    for (let x = 0; x <= width; x++) {
      const above = y > 0 && x < width ? (cellProvince[(y - 1) * width + x] as number) : -1;
      const below = y < height && x < width ? (cellProvince[y * width + x] as number) : -1;
      const kind = x < width ? edge(above, below) : 0;
      if (kind !== runKind) {
        if (runKind !== 0)
          (runKind === 1 ? border : coast).push(`M${runStart * SCALE} ${y * SCALE}H${x * SCALE}`);
        runKind = kind;
        runStart = x;
      }
    }
  }
  for (let x = 0; x <= width; x++) {
    let runKind = 0;
    let runStart = 0;
    for (let y = 0; y <= height; y++) {
      const left = x > 0 && y < height ? (cellProvince[y * width + x - 1] as number) : -1;
      const right = x < width && y < height ? (cellProvince[y * width + x] as number) : -1;
      const kind = y < height ? edge(left, right) : 0;
      if (kind !== runKind) {
        if (runKind !== 0)
          (runKind === 1 ? border : coast).push(`M${x * SCALE} ${runStart * SCALE}V${y * SCALE}`);
        runKind = kind;
        runStart = y;
      }
    }
  }
  out.push(
    `<path d="${border.join('')}" stroke="#6b5f50" stroke-width="1" fill="none" opacity="0.7"/>`,
  );
  out.push(`<path d="${coast.join('')}" stroke="#4a4036" stroke-width="1.8" fill="none"/>`);

  // Cities.
  for (const p of provinces) {
    out.push(
      `<circle cx="${(p.city.x + 0.5) * SCALE}" cy="${(p.city.y + 0.5) * SCALE}" r="${(2 + Math.min(3, p.population / 2)).toFixed(1)}" fill="#3a2f26" stroke="#f4efe4" stroke-width="1"/>`,
    );
  }
  out.push('</svg>');
  return out.join('\n');
}
