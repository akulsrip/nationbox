import type { WorldMap } from '@nationbox/sim';

export type ColourMode = 'biome' | 'province' | 'nation' | 'resources' | 'culture';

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

/** One colour per culture index. */
function cultureColour(index: number): string {
  return `hsl(${((index * 97 + 20) % 360).toFixed(0)} 45% 72%)`;
}

/** Deterministic pastel per province, spread by the golden angle. */
function provinceColour(id: number): string {
  const hue = (id * 137.508) % 360;
  const light = 78 + ((id * 7) % 3) * 4;
  return `hsl(${hue.toFixed(0)} 38% ${light}%)`;
}

/** Distinct, muted colour per nation. */
function nationColour(index: number): string {
  const palette = [
    '#d98b7a',
    '#7fa9c9',
    '#9bc27f',
    '#d9c06a',
    '#b08bc4',
    '#e0a06a',
    '#6fb8aa',
    '#c47f9a',
  ];
  return palette[index % palette.length] as string;
}

const FINITE_COLOURS = {
  ore: [120, 140, 170],
  fuel: [70, 60, 60],
  uranium: [110, 190, 60],
  rareMetals: [170, 90, 190],
} as const;

/** Resource view: finite deposits colour by the richest type, shaded by richness; others by food. */
function resourceColours(map: WorldMap): string[] {
  const kinds = Object.keys(FINITE_COLOURS) as (keyof typeof FINITE_COLOURS)[];
  const max = Object.fromEntries(
    kinds.map((k) => [k, Math.max(1e-9, ...map.provinces.map((p) => p.resources[k]))]),
  ) as Record<(typeof kinds)[number], number>;
  const maxFood = Math.max(1e-9, ...map.provinces.map((p) => p.resources.food));
  return map.provinces.map((p) => {
    let best: (typeof kinds)[number] | undefined;
    let bestScore = 0.12;
    for (const k of kinds) {
      const score = p.resources[k] / max[k];
      if (score > bestScore) {
        bestScore = score;
        best = k;
      }
    }
    if (!best) {
      const g = Math.round(235 - 60 * (p.resources.food / maxFood));
      return `rgb(${g + 5} ${g + 12} ${g - 20})`;
    }
    const [r, g, b] = FINITE_COLOURS[best];
    const mix = 0.35 + 0.65 * Math.min(1, bestScore);
    const lift = (c: number): number => Math.round(c * mix + 238 * (1 - mix));
    return `rgb(${lift(r)} ${lift(g)} ${lift(b)})`;
  });
}

const SCALE = 6;

interface Pt {
  x: number;
  y: number;
}

/** A boundary edge between two cells, directed clockwise around its `inside` province. */
interface Edge {
  a: number;
  b: number;
  inside: number;
  /** Province on the other side, or -1 for water. */
  outside: number;
  coast: boolean;
}

interface Chain {
  pts: Pt[];
  startKey: number;
  endKey: number;
  inside: number;
  outside: number;
  coast: boolean;
  /** True when the walk direction matches the clockwise direction around `inside`. */
  forward: boolean;
  closed: boolean;
}

/** Cut corners (Chaikin). Open chains keep their end points so shared borders still meet. */
function chaikin(pts: Pt[], closed: boolean, rounds: number): Pt[] {
  let cur = pts;
  for (let r = 0; r < rounds; r++) {
    const next: Pt[] = [];
    const n = cur.length;
    const last = closed ? n : n - 1;
    if (!closed) next.push(cur[0] as Pt);
    for (let i = 0; i < last; i++) {
      const p = cur[i] as Pt;
      const q = cur[(i + 1) % n] as Pt;
      next.push({ x: 0.75 * p.x + 0.25 * q.x, y: 0.75 * p.y + 0.25 * q.y });
      next.push({ x: 0.25 * p.x + 0.75 * q.x, y: 0.25 * p.y + 0.75 * q.y });
    }
    if (!closed) next.push(cur[n - 1] as Pt);
    cur = next;
  }
  return cur;
}

/** Average each point with its neighbours to iron out stair-steps (end points of open chains fixed). */
function relax(pts: Pt[], closed: boolean, passes: number): Pt[] {
  let cur = pts;
  for (let k = 0; k < passes; k++) {
    const n = cur.length;
    cur = cur.map((p, i) => {
      if (!closed && (i === 0 || i === n - 1)) return p;
      const a = cur[(i + n - 1) % n] as Pt;
      const b = cur[(i + 1) % n] as Pt;
      return { x: 0.25 * a.x + 0.5 * p.x + 0.25 * b.x, y: 0.25 * a.y + 0.5 * p.y + 0.25 * b.y };
    });
  }
  return cur;
}

const smoothChain = (pts: Pt[], closed: boolean): Pt[] => chaikin(relax(pts, closed, 3), closed, 2);

/** Trace all province and coast boundaries into chains that run between junctions. */
function traceChains(map: WorldMap): Chain[] {
  const { width, height, cellProvince } = map;
  const vkey = (x: number, y: number): number => y * (width + 1) + x;
  const vpt = (key: number): Pt => ({ x: key % (width + 1), y: Math.floor(key / (width + 1)) });
  const at = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= width || y >= height ? -1 : (cellProvince[y * width + x] as number);

  const edges: Edge[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = at(x, y);
      if (p < 0) continue;
      const sides: [number, number, number, number, number][] = [
        [at(x, y - 1), x, y, x + 1, y], // top, left to right
        [at(x + 1, y), x + 1, y, x + 1, y + 1], // right, top to bottom
        [at(x, y + 1), x + 1, y + 1, x, y + 1], // bottom, right to left
        [at(x - 1, y), x, y + 1, x, y], // left, bottom to top
      ];
      for (const [q, x1, y1, x2, y2] of sides) {
        if (q === p) continue;
        if (q >= 0 && p > q) continue; // shared edge: record once, from the lower id
        edges.push({ a: vkey(x1, y1), b: vkey(x2, y2), inside: p, outside: q, coast: q < 0 });
      }
    }
  }

  const incident = new Map<number, number[]>();
  edges.forEach((e, i) => {
    for (const v of [e.a, e.b]) {
      const list = incident.get(v);
      if (list) list.push(i);
      else incident.set(v, [i]);
    }
  });
  const used = new Array<boolean>(edges.length).fill(false);
  const chains: Chain[] = [];
  const isJunction = (v: number): boolean => (incident.get(v) as number[]).length !== 2;

  const walk = (startVertex: number, firstEdge: number): void => {
    const first = edges[firstEdge] as Edge;
    const pts: Pt[] = [vpt(startVertex)];
    const forward = first.a === startVertex;
    let v = startVertex;
    let e = firstEdge;
    for (;;) {
      used[e] = true;
      const edge = edges[e] as Edge;
      v = edge.a === v ? edge.b : edge.a;
      pts.push(vpt(v));
      if (isJunction(v) || v === startVertex) break;
      const next = (incident.get(v) as number[]).find((i) => i !== e && !used[i]);
      if (next === undefined) break;
      e = next;
    }
    const closed = v === startVertex;
    chains.push({
      pts: closed ? pts.slice(0, -1) : pts,
      startKey: startVertex,
      endKey: v,
      inside: first.inside,
      outside: first.outside,
      coast: first.coast,
      forward,
      closed,
    });
  };

  // Open chains first (from junctions), then any remaining closed loops.
  for (const [v, list] of [...incident.entries()].sort((a, b) => a[0] - b[0])) {
    if (!isJunction(v)) continue;
    for (const e of list) if (!used[e]) walk(v, e);
  }
  for (let e = 0; e < edges.length; e++) if (!used[e]) walk((edges[e] as Edge).a, e);
  return chains;
}

const fmt = (n: number): string => (Math.round(n * SCALE * 10) / 10).toString();
const pathOf = (pts: Pt[], closed: boolean): string =>
  `M${pts.map((p) => `${fmt(p.x)} ${fmt(p.y)}`).join('L')}${closed ? 'Z' : ''}`;

/** Closed outline loops for one province, built from the chains that bound it. */
function outlines(province: number, chains: readonly Chain[]): { pts: Pt[] }[] {
  const loops: { pts: Pt[] }[] = [];
  const segs: { pts: Pt[]; from: number; to: number; used: boolean }[] = [];
  for (const c of chains) {
    const isInside = c.inside === province;
    if (!isInside && c.outside !== province) continue;
    // Orient so the province is on the clockwise side.
    const alongStored = c.forward === isInside;
    if (c.closed) {
      const pts = smoothChain(c.pts, true);
      loops.push({ pts: alongStored ? pts : [...pts].reverse() });
      continue;
    }
    const pts = smoothChain(c.pts, false);
    if (alongStored) segs.push({ pts, from: c.startKey, to: c.endKey, used: false });
    else segs.push({ pts: [...pts].reverse(), from: c.endKey, to: c.startKey, used: false });
  }
  for (const first of segs) {
    if (first.used) continue;
    first.used = true;
    const pts = [...first.pts];
    let end = first.to;
    while (end !== first.from) {
      const next = segs.find((s) => !s.used && s.from === end);
      if (!next) break;
      next.used = true;
      pts.push(...next.pts.slice(1));
      end = next.to;
    }
    loops.push({ pts });
  }
  return loops;
}

/** Render the map as an SVG string: smoothed province outlines, borders, coast and cities. */
export function renderSvg(
  map: WorldMap,
  mode: ColourMode,
  owner?: readonly number[],
  /** Sea lanes to draw as dashed lines, each a list of cell coordinates. */
  lanes: readonly (readonly { x: number; y: number }[])[] = [],
): string {
  const { width, height, cellProvince, biome, biomes, provinces } = map;
  const chains = traceChains(map);
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width * SCALE} ${height * SCALE}" width="${width * SCALE}" height="${height * SCALE}">`,
    `<rect width="100%" height="100%" fill="${BIOME_COLOURS['ocean']}"/>`,
  );

  const shapes = provinces.map((p) => ({
    id: p.id,
    d: outlines(p.id, chains)
      .map((l) => pathOf(l.pts, true))
      .join(''),
  }));

  const resourceFills = mode === 'resources' ? resourceColours(map) : [];
  if (mode === 'province' || mode === 'nation' || mode === 'resources' || mode === 'culture') {
    for (const s of shapes) {
      const fill =
        mode === 'resources'
          ? (resourceFills[s.id] as string)
          : mode === 'culture'
            ? cultureColour((map.provinces[s.id] as { culture: number }).culture)
            : mode === 'nation' && owner
              ? nationColour(owner[s.id] as number)
              : provinceColour(s.id);
      out.push(`<path d="${s.d}" fill="${fill}" fill-rule="evenodd"/>`);
    }
  } else {
    // Biome colours are per cell (blocky by nature); clip them to the smoothed land outline.
    out.push(
      `<defs><clipPath id="land">${shapes.map((s) => `<path d="${s.d}" clip-rule="evenodd"/>`).join('')}</clipPath>`,
      '<filter id="soft" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="3.5"/></filter>',
      '<g id="cells">',
    );
    for (let y = 0; y < height; y++) {
      let x = 0;
      while (x < width) {
        const i = y * width + x;
        if ((cellProvince[i] as number) < 0) {
          x++;
          continue;
        }
        const colour = BIOME_COLOURS[biomes[biome[i] as number] as string] ?? '#cccccc';
        let end = x + 1;
        while (
          end < width &&
          (cellProvince[y * width + end] as number) >= 0 &&
          (BIOME_COLOURS[biomes[biome[y * width + end] as number] as string] ?? '#cccccc') ===
            colour
        ) {
          end++;
        }
        out.push(
          `<rect x="${x * SCALE}" y="${y * SCALE}" width="${(end - x) * SCALE + 0.5}" height="${SCALE + 0.5}" fill="${colour}"/>`,
        );
        x = end;
      }
    }
    // The cells go in once and are drawn twice: sharp underneath, softened on top, so biome
    // patches blend without fading at the coast.
    out.push(
      '</g></defs>',
      '<g clip-path="url(#land)"><use href="#cells"/><use href="#cells" filter="url(#soft)"/></g>',
    );
  }

  const border: string[] = [];
  const coast: string[] = [];
  const national: string[] = [];
  for (const c of chains) {
    const d = pathOf(smoothChain(c.pts, c.closed), c.closed);
    if (c.coast) coast.push(d);
    else if (owner && mode === 'nation' && owner[c.inside] !== owner[c.outside]) national.push(d);
    else border.push(d);
  }
  out.push(
    `<path d="${border.join('')}" stroke="#6b5f50" stroke-width="1" fill="none" opacity="0.7" stroke-linejoin="round"/>`,
  );
  out.push(
    `<path d="${national.join('')}" stroke="#3a2f26" stroke-width="2.4" fill="none" stroke-linejoin="round"/>`,
  );
  out.push(
    `<path d="${coast.join('')}" stroke="#4a4036" stroke-width="1.8" fill="none" stroke-linejoin="round"/>`,
  );

  if (lanes.length > 0) {
    const d = lanes
      .map((l) =>
        l.map((c, i) => `${i === 0 ? 'M' : 'L'}${fmt(c.x + 0.5)} ${fmt(c.y + 0.5)}`).join(''),
      )
      .join('');
    out.push(
      `<path d="${d}" stroke="#2f5d8a" stroke-width="1.4" stroke-dasharray="5 4" fill="none" opacity="0.85" stroke-linejoin="round"/>`,
    );
  }

  for (const p of provinces) {
    out.push(
      `<circle cx="${(p.city.x + 0.5) * SCALE}" cy="${(p.city.y + 0.5) * SCALE}" r="${(2 + Math.min(3, p.population / 2)).toFixed(1)}" fill="#3a2f26" stroke="#f4efe4" stroke-width="1"/>`,
    );
  }
  if (mode === 'resources') {
    const items = [
      ['ore', 'Ore'],
      ['fuel', 'Fuel'],
      ['uranium', 'Uranium'],
      ['rareMetals', 'Rare metals'],
    ] as const;
    items.forEach(([k, label], i) => {
      const [r, g, b] = FINITE_COLOURS[k];
      const y = 12 + i * 16;
      out.push(
        `<rect x="10" y="${y - 9}" width="12" height="12" fill="rgb(${r} ${g} ${b})"/>`,
        `<text x="28" y="${y + 1}" font-family="monospace" font-size="11" fill="#3a2f26">${label}</text>`,
      );
    });
    out.push(
      `<text x="10" y="${12 + items.length * 16 + 1}" font-family="monospace" font-size="11" fill="#6b5f50">paler = poor in finite resources, greener = more food</text>`,
    );
  }
  out.push('</svg>');
  return out.join('\n');
}
