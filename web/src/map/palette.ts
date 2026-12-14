import { defaultContent, ideologyDef, knowledgeOf } from '@nationbox/sim';
import type { WorldMap } from '@nationbox/sim';
import type { Snapshot } from '../protocol';

export type MapMode =
  'political' | 'terrain' | 'resources' | 'culture' | 'ideology' | 'unrest' | 'war' | 'intel';

export const MAP_MODES: { id: MapMode; label: string }[] = [
  { id: 'political', label: 'Political' },
  { id: 'terrain', label: 'Terrain' },
  { id: 'resources', label: 'Resources' },
  { id: 'culture', label: 'Culture' },
  { id: 'ideology', label: 'Ideology' },
  { id: 'unrest', label: 'Unrest' },
  { id: 'war', label: 'War' },
  { id: 'intel', label: 'Intel' },
];

/** Paper-and-ink palette (placeholder look). Colours are 0xRRGGBB. */
export const INK = 0x3a2f26;
export const PAPER = 0xf4efe4;
export const OCEAN = 0x1c3044;
/** Parchment that land colours are blended toward, so every map mode reads as printed ink on paper. */
export const PARCHMENT = 0xf0e6cc;

const BIOME: Record<string, number> = {
  ocean: 0x1c3044,
  mountain: 0xa89c8a,
  ice: 0xf2f4f4,
  tundra: 0xd9dccb,
  taiga: 0xa9bd9a,
  steppe: 0xd8d29f,
  desert: 0xe8d8a8,
  rainforest: 0x7fa77a,
  savanna: 0xcfc47e,
  forest: 0x9db98a,
  grassland: 0xc4d39a,
};

const NATIONS = [0xd98b7a, 0x7fa9c9, 0x9bc27f, 0xd9c06a, 0xb08bc4, 0xe0a06a, 0x6fb8aa, 0xc47f9a];

export const nationColour = (index: number): number => NATIONS[index % NATIONS.length] as number;

export function biomeColour(biome: string): number {
  return BIOME[biome] ?? 0xcccccc;
}

function hsl(h: number, s: number, l: number): number {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): number => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  const c = (v: number): number => Math.round(v * 255);
  return (c(f(0)) << 16) | (c(f(8)) << 8) | c(f(4));
}

export const cultureColour = (index: number): number => hsl((index * 97 + 20) % 360, 0.45, 0.72);

/** Blend colour `a` toward `b` by t (0..1). */
export function mix(a: number, b: number, t: number): number {
  const ch = (shift: number): number => {
    const x = (a >> shift) & 255;
    const y = (b >> shift) & 255;
    return Math.round(x + (y - x) * t);
  };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

const FINITE = {
  ore: 0x788caa,
  fuel: 0x463c3c,
  uranium: 0x6ebe3c,
  rareMetals: 0xaa5abe,
} as const;
export const FINITE_LABELS: { key: keyof typeof FINITE; label: string; colour: number }[] = [
  { key: 'ore', label: 'Ore', colour: FINITE.ore },
  { key: 'fuel', label: 'Fuel', colour: FINITE.fuel },
  { key: 'uranium', label: 'Uranium', colour: FINITE.uranium },
  { key: 'rareMetals', label: 'Rare metals', colour: FINITE.rareMetals },
];

/** Province index -> owner nation index (into snapshot.nations). */
export function ownersOf(snap: Snapshot, provinces: number): number[] {
  const owner = new Array<number>(provinces).fill(-1);
  snap.nations.forEach((n, i) => {
    for (const p of n.provinces) owner[p] = i;
  });
  return owner;
}

/** Province index -> controlling nation index (the occupier when occupied). */
export function controllersOf(snap: Snapshot, owner: readonly number[]): number[] {
  return owner.map((o, p) => {
    const occ = snap.provinceState[p]?.occupier;
    if (!occ) return o;
    const i = snap.nations.findIndex((n) => n.id === occ);
    return i >= 0 ? i : o;
  });
}

/** Fill colour of every province in the given mode. */
export function provinceFills(map: WorldMap, snap: Snapshot, mode: MapMode): number[] {
  return rawFills(map, snap, mode).map((c, p) => {
    const base = mix(c, PARCHMENT, 0.22);
    const dev = snap.provinceState[p]?.devastation ?? 0;
    return dev > 0.02 ? mix(base, 0x2b2118, Math.min(0.85, dev * 0.85)) : base;
  });
}

function rawFills(map: WorldMap, snap: Snapshot, mode: MapMode): number[] {
  const owner = ownersOf(snap, map.provinces.length);
  const control = controllersOf(snap, owner);
  const maxima = Object.fromEntries(
    FINITE_LABELS.map(({ key }) => [
      key,
      Math.max(1e-9, ...map.provinces.map((p) => p.resources[key])),
    ]),
  ) as Record<keyof typeof FINITE, number>;
  const maxFood = Math.max(1e-9, ...map.provinces.map((p) => p.resources.food));
  const yours = snap.view ? snap.nations.find((n) => n.id === snap.view?.nationId) : undefined;
  const know = snap.nations.map((n) => (yours ? knowledgeOf(snap, yours, n, defaultContent) : 1));
  return map.provinces.map((p) => {
    switch (mode) {
      case 'intel':
        return mix(0xe9e2d0, 0x3b6ea5, know[owner[p.id] as number] ?? 0);
      case 'political':
        return nationColour(owner[p.id] as number);
      case 'terrain':
        return mix(biomeColour(p.biome), 0xffffff, 0.1 * (1 - p.elevation));
      case 'culture':
        return cultureColour(p.culture);
      case 'ideology': {
        const n = snap.nations[owner[p.id] as number];
        return n ? Number(ideologyDef(defaultContent, n.ideology).color) : 0xcccccc;
      }
      case 'unrest': {
        const u = snap.provinceState[p.id]?.unrest ?? 0;
        return mix(0xe9e2d0, 0xc0392b, Math.min(1, u * 1.6));
      }
      case 'war': {
        const o = owner[p.id] as number;
        const c = control[p.id] as number;
        const atWar = snap.wars.some((w) => {
          const id = snap.nations[o]?.id;
          return w.attacker === id || w.defender === id;
        });
        const base = mix(nationColour(o), 0xe9e2d0, atWar ? 0.15 : 0.6);
        return c === o ? base : mix(nationColour(c), INK, 0.35);
      }
      case 'resources': {
        let best: keyof typeof FINITE = 'ore';
        let share = 0;
        for (const { key } of FINITE_LABELS) {
          const s = p.resources[key] / (maxima[key] as number);
          if (s > share) {
            share = s;
            best = key;
          }
        }
        const food = mix(0xe9e2d0, 0x8fbf6a, p.resources.food / maxFood);
        return mix(food, FINITE[best], Math.min(0.9, share * 1.2));
      }
    }
  });
}
