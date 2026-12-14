/** Procedural flags: a pure function of the nation's id, so a nation keeps its flag. Placeholder
 *  generator for the map and side panel; the customise-country screen will edit these later.
 *  Flags live on a 3 by 2 grid. Shapes are plain data so Pixi and SVG draw the same flag. */
export type FlagShape =
  | { kind: 'rect'; x: number; y: number; w: number; h: number; colour: number }
  | { kind: 'circle'; x: number; y: number; r: number; colour: number }
  | { kind: 'poly'; pts: number[]; colour: number };

const PALETTE = [
  0xb3392f, 0x1f4e8c, 0x2f7a4a, 0xe0b23a, 0xf2ede0, 0x2b2b33, 0x7a3f8f, 0x2a8f9a, 0xd9742b,
];

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

export function flagShapes(id: string): FlagShape[] {
  let h = hash(id);
  const next = (n: number): number => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    return (h >>> 8) % n;
  };
  const colours: number[] = [];
  while (colours.length < 3) {
    const c = PALETTE[next(PALETTE.length)] as number;
    if (!colours.includes(c)) colours.push(c);
  }
  const [a, b, c] = colours as [number, number, number];
  const layout = next(6);
  const out: FlagShape[] = [{ kind: 'rect', x: 0, y: 0, w: 3, h: 2, colour: a }];
  switch (layout) {
    case 0: // horizontal bands
      out.push({ kind: 'rect', x: 0, y: 2 / 3, w: 3, h: 2 / 3, colour: b });
      out.push({ kind: 'rect', x: 0, y: 4 / 3, w: 3, h: 2 / 3, colour: c });
      break;
    case 1: // vertical bands
      out.push({ kind: 'rect', x: 1, y: 0, w: 1, h: 2, colour: b });
      out.push({ kind: 'rect', x: 2, y: 0, w: 1, h: 2, colour: c });
      break;
    case 2: // cross
      out.push({ kind: 'rect', x: 0, y: 0.75, w: 3, h: 0.5, colour: b });
      out.push({ kind: 'rect', x: 0.8, y: 0, w: 0.5, h: 2, colour: b });
      break;
    case 3: // disc
      out.push({ kind: 'circle', x: 1.5, y: 1, r: 0.6, colour: b });
      break;
    case 4: // triangle at the hoist, plus a stripe
      out.push({ kind: 'rect', x: 0, y: 0.8, w: 3, h: 0.4, colour: c });
      out.push({ kind: 'poly', pts: [0, 0, 1.5, 1, 0, 2], colour: b });
      break;
    default: // canton
      out.push({ kind: 'rect', x: 0, y: 0, w: 1.4, h: 1.1, colour: b });
      out.push({ kind: 'circle', x: 0.7, y: 0.55, r: 0.3, colour: c });
  }
  return out;
}

export const FLAG_RATIO = 1.5;
