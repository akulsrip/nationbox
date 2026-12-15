import type { WorldMap } from '@nationbox/sim';
import { flagShapes } from './flag';

/**
 * The land and sea of the map, drawn by one fragment shader on its own WebGL canvas under the Pixi
 * canvas (arrows, outlines of the selection and the cities stay in Pixi on top). Provinces are a
 * texture of ids per map cell, so edges stay crisp at any zoom: the shader finds borders by
 * comparing ids around each pixel (with a little noise on the sample position, which makes the
 * outlines rugged instead of smooth), then adds the flag fill, relief, the hatch band along nation
 * borders, hover shading and the water lines. See docs/web.md.
 */

/** Nations the shader can draw flags for. */
export const MAX_NATIONS = 32;
/** Samples along a nation's spine that bend and size its hover name. */
const SPINE = 24;
const FLAG_W = 384;
const FLAG_H = 256;
/** Distances are stored in 8 bits: this many cells is full scale. */
const BORDER_RANGE = 16;
const SEA_RANGE = 12;

export interface LandData {
  /** Province index -> 0xRRGGBB fill (already blended toward parchment). */
  fills: readonly number[];
  /** Province index -> owning nation index, or -1. */
  owner: readonly number[];
  /** Province index -> controlling nation index (the occupier when occupied), or -1. */
  control: readonly number[];
  /** Nation ids, in index order, for the flag atlas. */
  nationIds: readonly string[];
  /** Fill land with flags (Political layer) instead of data colours. */
  flags: boolean;
  /** Strength of the elevation shading (0 off, 1 normal, 2 terrain). */
  relief: number;
}

export interface View {
  /** Screen position (CSS px) of the map's top-left corner. */
  x: number;
  y: number;
  /** CSS px per map cell. */
  pxPerCell: number;
}

const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uId;
uniform sampler2D uProv;
uniform sampler2D uDist;
uniform sampler2D uSea;
uniform sampler2D uElev;
uniform sampler2D uFlags;
uniform vec2 uMap;
uniform vec2 uCanvas;
uniform vec3 uView;
uniform float uDpr;
uniform float uFlagMode;
uniform float uRelief;
uniform float uHover;
uniform vec3 uSel;
uniform sampler2D uText;
uniform float uTextOn;
uniform vec4 uTA;
uniform vec4 uTB;
uniform float uTC[${SPINE}];
uniform float uTH[${SPINE}];
uniform vec4 uBox[${MAX_NATIONS}];
out vec4 outColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec2 jitter(vec2 c) {
  return (vec2(vnoise(c * 1.9), vnoise(c * 1.9 + 37.2)) - 0.5) * 0.9;
}
/** Texel data at a map position: id (0 sea), owner + 1, controller + 1. */
vec3 idAt(vec2 c) {
  vec2 q = floor(c + jitter(c));
  if (q.x < 0.0 || q.y < 0.0 || q.x >= uMap.x || q.y >= uMap.y) return vec3(0.0);
  vec4 t = texture(uId, (q + 0.5) / uMap);
  float id = floor(t.r * 255.0 + 0.5) + floor(t.g * 255.0 + 0.5) * 256.0;
  return vec3(id, floor(t.b * 255.0 + 0.5), floor(t.a * 255.0 + 0.5));
}

const vec2 DIRS[8] = vec2[8](
  vec2(1.0, 0.0), vec2(0.7071, 0.7071), vec2(0.0, 1.0), vec2(-0.7071, 0.7071),
  vec2(-1.0, 0.0), vec2(-0.7071, -0.7071), vec2(0.0, -1.0), vec2(0.7071, -0.7071));

void main() {
  vec2 fc = vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y) / uDpr;
  vec2 p = (fc - uView.xy) / uView.z;
  vec2 uv = p / uMap;
  vec3 here = idAt(p);
  bool land = here.x > 0.5;
  vec3 col;
  const vec3 INK = vec3(0.10, 0.08, 0.06);
  if (!land) {
    col = vec3(0.110, 0.188, 0.267);
    float ds = texture(uSea, uv).r * ${SEA_RANGE}.0;
    float glow = 0.07 * (1.0 - smoothstep(0.0, 2.8, ds))
               + 0.09 * (1.0 - smoothstep(0.0, 1.8, ds))
               + 0.12 * (1.0 - smoothstep(0.0, 1.0, ds))
               + 0.16 * (1.0 - smoothstep(0.0, 0.4, ds));
    col = mix(col, vec3(0.56, 0.71, 0.81), min(0.5, glow));
    // Faint swell lines in open water, fading out near the coast.
    float wv = sin((p.x * 0.5 + p.y * 0.8 + sin(p.y * 0.21 + p.x * 0.09) * 2.5) * 0.9);
    float line = smoothstep(0.965, 1.0, wv);
    col += vec3(0.04, 0.06, 0.08) * line * smoothstep(3.0, 8.0, ds);
  } else {
    float pid = here.x - 1.0;
    col = texelFetch(uProv, ivec2(int(mod(pid, 64.0)), int(pid / 64.0)), 0).rgb;
    float owner = here.y;
    if (uFlagMode > 0.5 && owner > 0.5) {
      vec4 b = uBox[int(owner) - 1];
      vec2 f = (p - b.xy) / b.zw + 0.5;
      if (f.x >= 0.0 && f.x <= 1.0 && f.y >= 0.0 && f.y <= 1.0) {
        float row = owner - 1.0;
        vec3 fl = texture(uFlags, vec2(f.x, (row + f.y) / ${MAX_NATIONS}.0)).rgb;
        col = mix(vec3(0.94, 0.90, 0.80), fl, 0.86);
      }
    }
    // Relief: light from the north-west on the elevation.
    float e0 = texture(uElev, uv).r;
    vec2 px = 1.0 / uMap;
    float ex = texture(uElev, uv + vec2(px.x, 0.0)).r - texture(uElev, uv - vec2(px.x, 0.0)).r;
    float ey = texture(uElev, uv + vec2(0.0, px.y)).r - texture(uElev, uv - vec2(0.0, px.y)).r;
    float shade = (ex + ey) * 7.0 * uRelief;
    col *= 1.0 - 0.05 * uRelief * e0 + clamp(shade, -0.25, 0.25) * (uRelief > 1.5 ? 0.8 : 0.3);
    // Hatch band just inside the nation border, strongest at the border, fading inward.
    float d = texture(uDist, uv).r * ${BORDER_RANGE}.0;
    float stripe = step(0.5, fract((gl_FragCoord.x - gl_FragCoord.y) / (5.0 * uDpr)));
    float hov = (owner > 0.5 && abs(owner - 1.0 - uHover) < 0.5) ? 1.0 : 0.0;
    float band = 1.0 - smoothstep(0.0, 5.0, d);
    col = mix(col, INK, stripe * mix(0.5 * band, 0.42, hov));
    col *= 1.0 - hov * 0.5 * (1.0 - smoothstep(0.0, 7.0, d));
    if (hov > 0.5 && uTextOn > 0.5) {
      // The nation's name follows the spine of its largest landmass and is cropped by the border.
      vec2 q = p - uTA.xy;
      float t = dot(q, uTA.zw);
      float sPos = dot(q, vec2(-uTA.w, uTA.z));
      float fb = (t - uTB.x) / (uTB.y - uTB.x);
      if (fb >= 0.0 && fb <= 1.0) {
        float fi = fb * float(${SPINE - 1});
        int i0 = int(floor(fi));
        int i1 = min(i0 + 1, ${SPINE - 1});
        float fr = fi - float(i0);
        float c = mix(uTC[i0], uTC[i1], fr);
        float hh = max(0.5, min(mix(uTH[i0], uTH[i1], fr), uTB.z));
        float vv = (sPos - c) / hh;
        if (abs(vv) <= 1.0) {
          float a = texture(uText, vec2(fb, 0.5 + 0.5 * vv)).a;
          col = mix(col, vec3(1.0), a * 0.5);
        }
      }
    }
  }
  // Outlines by comparing ids around the pixel: coast and nation borders heavy, provinces hairline.
  float rN = 1.15 / uView.z;
  float rP = 0.55 / uView.z;
  float coast = 0.0;
  float nat = 0.0;
  float prov = 0.0;
  float occ = 0.0;
  for (int k = 0; k < 8; k++) {
    vec3 a = idAt(p + DIRS[k] * rN);
    bool al = a.x > 0.5;
    if (al != land) coast += 1.0;
    else if (land && a.y != here.y) nat += 1.0;
    vec3 c = idAt(p + DIRS[k] * rP);
    if (c.x > 0.5 && land && c.x != here.x && c.y == here.y) {
      prov += 1.0;
      if (c.z != c.y || here.z != here.y) occ += 1.0;
    }
  }
  float heavy = clamp(max(coast, nat) / 4.0, 0.0, 1.0);
  float hair = clamp(prov / 4.0, 0.0, 1.0);
  float dash = occ > 0.5 ? step(0.5, fract((fc.x + fc.y) / 9.0)) : 1.0;
  col = mix(col, vec3(0.24, 0.20, 0.16), hair * 0.55 * dash);
  col = mix(col, INK, heavy);
  // Your provinces, the hovered province and the selected one: edges found with the very same
  // jittered id lookups as the hairlines above, so they follow them exactly.
  if (land) {
    float yoursEdge = 0.0;
    float hovEdge = 0.0;
    float selEdge = 0.0;
    for (int k = 0; k < 8; k++) {
      for (int m = 1; m <= 2; m++) {
        vec3 c = idAt(p + DIRS[k] * (1.3 * float(m) / uView.z));
        if (c.x != here.x) {
          if (uSel.z > 0.5 && here.y == uSel.z) yoursEdge = 1.0;
          if (uSel.y > 0.5 && here.x == uSel.y) hovEdge = 1.0;
          if (uSel.x > 0.5 && here.x == uSel.x) selEdge = 1.0;
        }
      }
    }
    col = mix(col, vec3(0.49, 0.77, 1.0), yoursEdge * 0.95);
    col = mix(col, vec3(1.0), hovEdge * 0.85);
    col = mix(col, vec3(0.94, 0.72, 0.25), selEdge);
  }
  outColor = vec4(col, 1.0);
}
`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type) as WebGLShader;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error(`Shader error: ${gl.getShaderInfoLog(sh) ?? ''}`);
  }
  return sh;
}

/** Distance (in cells) to the nearest seed cell, by a two-pass chamfer sweep. */
export function distanceField(
  w: number,
  h: number,
  seed: (i: number) => boolean,
  range: number,
): Uint8Array {
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = seed(i) ? 0 : INF;
  const D = Math.SQRT2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i] as number;
      if (x > 0) v = Math.min(v, (d[i - 1] as number) + 1);
      if (y > 0) {
        v = Math.min(v, (d[i - w] as number) + 1);
        if (x > 0) v = Math.min(v, (d[i - w - 1] as number) + D);
        if (x < w - 1) v = Math.min(v, (d[i - w + 1] as number) + D);
      }
      d[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i] as number;
      if (x < w - 1) v = Math.min(v, (d[i + 1] as number) + 1);
      if (y < h - 1) {
        v = Math.min(v, (d[i + w] as number) + 1);
        if (x < w - 1) v = Math.min(v, (d[i + w + 1] as number) + D);
        if (x > 0) v = Math.min(v, (d[i + w - 1] as number) + D);
      }
      d[i] = v;
    }
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.round(Math.min(1, (d[i] as number) / range) * 255);
  }
  return out;
}

/** The flag of every nation, one row each, drawn with the same shapes as the side panel. */
function flagAtlas(ids: readonly string[]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = FLAG_W;
  c.height = FLAG_H * MAX_NATIONS;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const k = FLAG_W / 3;
  const css = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
  ids.slice(0, MAX_NATIONS).forEach((id, row) => {
    ctx.save();
    ctx.translate(0, row * FLAG_H);
    ctx.beginPath();
    ctx.rect(0, 0, FLAG_W, FLAG_H);
    ctx.clip();
    for (const sh of flagShapes(id)) {
      ctx.fillStyle = css(sh.colour);
      ctx.beginPath();
      if (sh.kind === 'rect') ctx.rect(sh.x * k, sh.y * k, sh.w * k, sh.h * k);
      else if (sh.kind === 'circle') ctx.arc(sh.x * k, sh.y * k, sh.r * k, 0, Math.PI * 2);
      else {
        sh.pts.forEach((v, i) => {
          if (i % 2 === 1) return;
          const y = (sh.pts[i + 1] as number) * k;
          if (i === 0) ctx.moveTo(v * k, y);
          else ctx.lineTo(v * k, y);
        });
        ctx.closePath();
      }
      ctx.fill();
    }
    ctx.restore();
  });
  return c;
}

interface NameLayout {
  /** Origin and unit axis of the nation's largest landmass, in cells. */
  ox: number;
  oy: number;
  ax: number;
  ay: number;
  /** Extent of the name along the axis, and the tallest the letters may get (half height). */
  t0: number;
  t1: number;
  cap: number;
  /** Per spine sample: cross-axis centre and half thickness. */
  centre: Float32Array;
  half: Float32Array;
  image: HTMLCanvasElement;
}

/**
 * Fit a name to a nation: take its largest connected landmass, find its long axis and, along that
 * axis, the centre line and thickness of the shape, so the name can bend with it and stay inside.
 */
function layoutName(
  nationOf: Uint8Array,
  w: number,
  h: number,
  id: number,
  name: string,
): NameLayout | null {
  const seen = new Uint8Array(nationOf.length);
  let best: number[] = [];
  for (let i = 0; i < nationOf.length; i++) {
    if (nationOf[i] !== id || seen[i]) continue;
    const comp: number[] = [i];
    seen[i] = 1;
    for (let k = 0; k < comp.length; k++) {
      const c = comp[k] as number;
      const x = c % w;
      const y = (c - x) / w;
      const nb = [
        x > 0 ? c - 1 : -1,
        x < w - 1 ? c + 1 : -1,
        y > 0 ? c - w : -1,
        y < h - 1 ? c + w : -1,
      ];
      for (const q of nb) {
        if (q >= 0 && nationOf[q] === id && !seen[q]) {
          seen[q] = 1;
          comp.push(q);
        }
      }
    }
    if (comp.length > best.length) best = comp;
  }
  if (best.length < 4) return null;
  // The text bitmap first: its proportions decide how big the name can get.
  const c2 = document.createElement('canvas');
  const ctx = c2.getContext('2d') as CanvasRenderingContext2D;
  // Heavy, extended grotesque (Archivo at full width), slanted by hand into an oblique.
  const font = (px: number): string => `900 ${px}px "Archivo Variable", Arial, sans-serif`;
  const slant = 0.2;
  ctx.font = font(100);
  ctx.fontStretch = 'expanded';
  const w100 = Math.max(1, ctx.measureText(name).width);
  const px = (960 / (w100 + 100 * slant * 0.75)) * 100;
  c2.width = 1024;
  c2.height = Math.ceil(px * 1.1);
  ctx.font = font(px);
  ctx.fontStretch = 'expanded';
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'middle';
  ctx.translate(12 + px * slant * 0.4, c2.height / 2);
  ctx.transform(1, 0, -slant, 1, 0, 0);
  ctx.fillText(name, 0, 0);
  const aspect = c2.width / c2.height;

  const xs = new Float32Array(best.length);
  const ys = new Float32Array(best.length);
  let mx = 0;
  let my = 0;
  best.forEach((c, k) => {
    xs[k] = (c % w) + 0.5;
    ys[k] = Math.floor(c / w) + 0.5;
    mx += xs[k] as number;
    my += ys[k] as number;
  });
  mx /= best.length;
  my /= best.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let k = 0; k < best.length; k++) {
    const dx = (xs[k] as number) - mx;
    const dy = (ys[k] as number) - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const base = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const NB = 48;
  /** Least-squares parabola c(u) = k0 + k1 u + k2 u^2 through (u, c) points, by elimination. */
  const fit = (us: number[], cs: number[]): [number, number, number] => {
    let n0 = 0,
      n1 = 0,
      n2 = 0,
      n3 = 0,
      n4 = 0,
      m0 = 0,
      m1 = 0,
      m2 = 0;
    us.forEach((u, k) => {
      const c = cs[k] as number;
      n0 += 1;
      n1 += u;
      n2 += u * u;
      n3 += u ** 3;
      n4 += u ** 4;
      m0 += c;
      m1 += c * u;
      m2 += c * u * u;
    });
    const sys = [
      [n0, n1, n2, m0],
      [n1, n2, n3, m1],
      [n2, n3, n4, m2],
    ];
    for (let c = 0; c < 3; c++) {
      let piv = c;
      for (let r = c + 1; r < 3; r++) {
        if (Math.abs(sys[r]?.[c] ?? 0) > Math.abs(sys[piv]?.[c] ?? 0)) piv = r;
      }
      const pr = sys[piv];
      const cr = sys[c];
      if (!pr || !cr || Math.abs(pr[c] ?? 0) < 1e-9) return [m0 / Math.max(1, n0), 0, 0];
      sys[piv] = cr;
      sys[c] = pr;
      for (let r = 0; r < 3; r++) {
        const row = sys[r];
        if (r === c || !row) continue;
        const f = (row[c] ?? 0) / (pr[c] ?? 1);
        for (let q = c; q < 4; q++) row[q] = (row[q] ?? 0) - f * (pr[q] ?? 0);
      }
    }
    return [
      (sys[0]?.[3] ?? 0) / (sys[0]?.[0] ?? 1),
      (sys[1]?.[3] ?? 0) / (sys[1]?.[1] ?? 1),
      (sys[2]?.[3] ?? 0) / (sys[2]?.[2] ?? 1),
    ];
  };
  // Try several reading directions and every stretch of the shape; keep the layout that lets the
  // name be longest (and so tallest) while staying inside along one simple arc.
  let top: {
    score: number;
    ax: number;
    ay: number;
    t0: number;
    t1: number;
    tMid: number;
    tHalf: number;
    k: [number, number, number];
  } | null = null;
  for (let step = -6; step <= 6; step++) {
    const angle = Math.max(-0.6, Math.min(0.6, base + step * 0.1));
    const ax = Math.cos(angle);
    const ay = Math.sin(angle);
    let tmin = Infinity;
    let tmax = -Infinity;
    const ts = new Float32Array(best.length);
    const ss = new Float32Array(best.length);
    for (let k = 0; k < best.length; k++) {
      const dx = (xs[k] as number) - mx;
      const dy = (ys[k] as number) - my;
      ts[k] = dx * ax + dy * ay;
      ss[k] = -dx * ay + dy * ax;
      tmin = Math.min(tmin, ts[k] as number);
      tmax = Math.max(tmax, ts[k] as number);
    }
    const span = tmax - tmin;
    if (span < 1) continue;
    const binW = span / NB;
    const lo = new Array<number>(NB).fill(Infinity);
    const hi = new Array<number>(NB).fill(-Infinity);
    const cnt = new Array<number>(NB).fill(0);
    for (let k = 0; k < best.length; k++) {
      const b = Math.min(NB - 1, Math.floor((((ts[k] as number) - tmin) / span) * NB));
      cnt[b] = (cnt[b] as number) + 1;
      lo[b] = Math.min(lo[b] as number, ss[k] as number);
      hi[b] = Math.max(hi[b] as number, ss[k] as number);
    }
    const centre = lo.map((v, b) => (v + (hi[b] as number)) / 2);
    // A stretch with holes (another nation's land in the way) has no room for letters.
    const half = lo.map((v, b) => {
      const thick = (hi[b] as number) - v + 1;
      return (cnt[b] as number) < 0.85 * thick * binW ? 0 : (thick - 1) / 2;
    });
    for (let a = 0; a < NB - 2; a++) {
      if (!Number.isFinite(lo[a])) continue;
      for (let z = a + 2; z < NB; z++) {
        if (!Number.isFinite(lo[z])) break;
        const L = (z + 1 - a) * binW;
        const ta = tmin + a * binW;
        const tMid = ta + L / 2;
        const tHalf = L / 2;
        const us: number[] = [];
        const cs: number[] = [];
        for (let b = a; b <= z; b++) {
          us.push((tmin + (b + 0.5) * binW - tMid) / tHalf);
          cs.push(centre[b] as number);
        }
        const k = fit(us, cs);
        let eff = Infinity;
        us.forEach((u, q) => {
          const arc = k[0] + k[1] * u + k[2] * u * u;
          const room = (half[a + q] as number) - Math.abs((cs[q] as number) - arc);
          eff = Math.min(eff, room);
        });
        if (eff <= 0) continue;
        const len = Math.min(L, 2 * eff * aspect * 0.92);
        if (!top || len > top.score) {
          top = { score: len, ax, ay, t0: tMid - len / 2, t1: tMid + len / 2, tMid, tHalf, k };
        }
      }
    }
  }
  if (!top) return null;
  const cOut = new Float32Array(SPINE);
  const hOut = new Float32Array(SPINE);
  const letterHalf = top.score / aspect / 2;
  for (let q = 0; q < SPINE; q++) {
    const t = top.t0 + (q / (SPINE - 1)) * (top.t1 - top.t0);
    const u = (t - top.tMid) / top.tHalf;
    cOut[q] = top.k[0] + top.k[1] * u + top.k[2] * u * u;
    hOut[q] = Math.max(0.5, letterHalf);
  }
  return {
    ox: mx,
    oy: my,
    ax: top.ax,
    ay: top.ay,
    t0: top.t0,
    t1: top.t1,
    cap: letterHalf,
    centre: cOut,
    half: hOut,
    image: c2,
  };
}

export class LandLayer {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private tex: Record<'id' | 'prov' | 'dist' | 'sea' | 'elev' | 'flags' | 'text', WebGLTexture>;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private w: number;
  private h: number;
  private landCells: Uint8Array;
  private seaDist: Uint8Array;
  private view: View = { x: 0, y: 0, pxPerCell: 1 };
  private hover = -1;
  private marks: [number, number, number] = [0, 0, 0];
  private names: string[] = [];
  private nationOf = new Uint8Array(0);
  /** Layout of the hovered nation's name (see layoutName), or null. */
  private nameLayout: NameLayout | null = null;
  private flagMode = 0;
  private relief = 1;
  private boxes = new Float32Array(MAX_NATIONS * 4);
  /** Bounding box of each nation in map cells (centre and size), for labels. */
  bounds: { cx: number; cy: number; w: number; h: number }[] = [];
  private nationSig = '';
  private flagSig = '';
  private dirty = true;
  private dpr = 1;
  private cssW = 1;
  private cssH = 1;

  constructor(private readonly map: WorldMap) {
    this.w = map.width;
    this.h = map.height;
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
    const gl = this.canvas.getContext('webgl2', { antialias: false, alpha: false });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    const prog = gl.createProgram() as WebGLProgram;
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Program error: ${gl.getProgramInfoLog(prog) ?? ''}`);
    }
    this.prog = prog;
    gl.useProgram(prog);
    for (const name of [
      'uId',
      'uProv',
      'uDist',
      'uSea',
      'uElev',
      'uFlags',
      'uMap',
      'uCanvas',
      'uView',
      'uDpr',
      'uFlagMode',
      'uRelief',
      'uHover',
      'uBox',
      'uText',
      'uSel',
      'uTextOn',
      'uTA',
      'uTB',
      'uTC[0]',
      'uTH[0]',
    ]) {
      this.u[name] = gl.getUniformLocation(prog, name);
    }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const make = (): WebGLTexture => gl.createTexture() as WebGLTexture;
    this.tex = {
      id: make(),
      prov: make(),
      dist: make(),
      sea: make(),
      elev: make(),
      flags: make(),
      text: make(),
    };
    const n = this.w * this.h;
    this.landCells = new Uint8Array(n);
    for (let i = 0; i < n; i++) this.landCells[i] = (map.cellProvince[i] as number) >= 0 ? 1 : 0;
    this.seaDist = distanceField(this.w, this.h, (i) => this.landCells[i] === 1, SEA_RANGE);
    const elev = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      elev[i] = Math.round(Math.min(1, (map.elevation[i] as number) / 1000) * 255);
    }
    this.upload('sea', this.seaDist, this.w, this.h, gl.R8, gl.RED, gl.LINEAR);
    this.upload('elev', elev, this.w, this.h, gl.R8, gl.RED, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }

  private upload(
    name: keyof LandLayer['tex'],
    data: ArrayBufferView,
    w: number,
    h: number,
    internal: number,
    format: number,
    filter: number,
  ): void {
    const gl = this.gl;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[name]);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Provinces, owners, colours and flags changed. */
  setData(d: LandData): void {
    const gl = this.gl;
    const { map } = this;
    const n = this.w * this.h;
    const ids = new Uint8Array(n * 4);
    const nationOf = new Uint8Array(n);
    this.nationOf = nationOf;
    for (let i = 0; i < n; i++) {
      const p = map.cellProvince[i] as number;
      if (p < 0) continue;
      const o = (d.owner[p] as number) + 1;
      const c = (d.control[p] as number) + 1;
      ids[i * 4] = (p + 1) & 255;
      ids[i * 4 + 1] = (p + 1) >> 8;
      ids[i * 4 + 2] = Math.max(0, o);
      ids[i * 4 + 3] = Math.max(0, c);
      nationOf[i] = Math.max(0, o);
    }
    this.upload('id', ids, this.w, this.h, gl.RGBA8, gl.RGBA, gl.NEAREST);
    // Per-province fill colours, 64 per row.
    const rows = Math.max(1, Math.ceil(map.provinces.length / 64));
    const prov = new Uint8Array(64 * rows * 4);
    d.fills.forEach((c, i) => {
      prov[i * 4] = (c >> 16) & 255;
      prov[i * 4 + 1] = (c >> 8) & 255;
      prov[i * 4 + 2] = c & 255;
      prov[i * 4 + 3] = 255;
    });
    this.upload('prov', prov, 64, rows, gl.RGBA8, gl.RGBA, gl.NEAREST);
    // Distance to the nearest nation border (owner changes), and each nation's flag box.
    const w = this.w;
    const sig = d.owner.join(',');
    if (sig !== this.nationSig) {
      this.nationSig = sig;
      const border = (i: number): boolean => {
        const o = nationOf[i] as number;
        if (o === 0) return true;
        const x = i % w;
        const y = (i - x) / w;
        return (
          (x > 0 && nationOf[i - 1] !== o) ||
          (x < w - 1 && nationOf[i + 1] !== o) ||
          (y > 0 && nationOf[i - w] !== o) ||
          (y < this.h - 1 && nationOf[i + w] !== o)
        );
      };
      const dist = distanceField(w, this.h, (i) => nationOf[i] === 0 || border(i), BORDER_RANGE);
      this.upload('dist', dist, w, this.h, gl.R8, gl.RED, gl.LINEAR);
      const minX = new Array<number>(MAX_NATIONS).fill(Infinity);
      const minY = new Array<number>(MAX_NATIONS).fill(Infinity);
      const maxX = new Array<number>(MAX_NATIONS).fill(-Infinity);
      const maxY = new Array<number>(MAX_NATIONS).fill(-Infinity);
      for (let i = 0; i < n; i++) {
        const o = (nationOf[i] as number) - 1;
        if (o < 0 || o >= MAX_NATIONS) continue;
        const x = i % w;
        const y = (i - x) / w;
        minX[o] = Math.min(minX[o] as number, x);
        maxX[o] = Math.max(maxX[o] as number, x + 1);
        minY[o] = Math.min(minY[o] as number, y);
        maxY[o] = Math.max(maxY[o] as number, y + 1);
      }
      this.bounds = [];
      for (let o = 0; o < MAX_NATIONS; o++) {
        if (!Number.isFinite(minX[o])) {
          this.boxes.set([0, 0, 1, 1], o * 4);
          this.bounds.push({ cx: 0, cy: 0, w: 0, h: 0 });
          continue;
        }
        // The flag keeps its 3:2 proportions, is centred on the nation and just covers it.
        const bw = (maxX[o] as number) - (minX[o] as number);
        const bh = (maxY[o] as number) - (minY[o] as number);
        const s = Math.max(bw / 3, bh / 2);
        this.bounds.push({
          cx: ((minX[o] as number) + (maxX[o] as number)) / 2,
          cy: ((minY[o] as number) + (maxY[o] as number)) / 2,
          w: bw,
          h: bh,
        });
        this.boxes.set(
          [
            ((minX[o] as number) + (maxX[o] as number)) / 2,
            ((minY[o] as number) + (maxY[o] as number)) / 2,
            3 * s,
            2 * s,
          ],
          o * 4,
        );
      }
    }
    const fsig = d.nationIds.join(',');
    if (fsig !== this.flagSig) {
      this.flagSig = fsig;
      gl.bindTexture(gl.TEXTURE_2D, this.tex.flags);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, flagAtlas(d.nationIds));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    this.flagMode = d.flags ? 1 : 0;
    this.relief = d.relief;
    this.dirty = true;
  }

  /** The nation to shade under the pointer, or -1. */
  setHover(nation: number): void {
    if (nation !== this.hover) {
      this.hover = nation;
      this.nameLayout = null;
      if (nation >= 0 && this.names[nation]) this.uploadName(nation);
      this.dirty = true;
    }
  }

  /** Outlines: selected province, hovered province (indices or -1) and your nation index (or -1). */
  setMarks(selected: number, hovered: number, yours: number): void {
    const m: [number, number, number] = [selected + 1, hovered + 1, yours + 1];
    if (m[0] !== this.marks[0] || m[1] !== this.marks[1] || m[2] !== this.marks[2]) {
      this.marks = m;
      this.dirty = true;
    }
  }

  /** Nation names by index, for the hover name. */
  setNames(names: string[]): void {
    this.names = names;
    this.nameLayout = null;
    if (this.hover >= 0 && names[this.hover]) this.uploadName(this.hover);
    this.dirty = true;
  }

  private uploadName(nation: number): void {
    const name = (this.names[nation] ?? '').toUpperCase();
    const layout = layoutName(this.nationOf, this.w, this.h, nation + 1, name);
    if (!layout) return;
    this.nameLayout = layout;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex.text);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, layout.image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Where the map sits on screen. */
  setView(v: View): void {
    if (v.x !== this.view.x || v.y !== this.view.y || v.pxPerCell !== this.view.pxPerCell) {
      this.view = { ...v };
      this.dirty = true;
    }
  }

  /** Match the canvas to its element (CSS size and device pixel ratio). */
  resize(cssW: number, cssH: number, dpr: number): void {
    if (cssW === this.cssW && cssH === this.cssH && dpr === this.dpr) return;
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(cssW * dpr));
    this.canvas.height = Math.max(1, Math.round(cssH * dpr));
    this.dirty = true;
  }

  /** Draw if anything changed since the last frame. */
  draw(): void {
    if (!this.dirty) return;
    this.dirty = false;
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.prog);
    const bind = (unit: number, name: keyof LandLayer['tex'], uniform: string): void => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, this.tex[name]);
      gl.uniform1i(this.u[uniform] as WebGLUniformLocation, unit);
    };
    bind(0, 'id', 'uId');
    bind(1, 'prov', 'uProv');
    bind(2, 'dist', 'uDist');
    bind(3, 'sea', 'uSea');
    bind(4, 'elev', 'uElev');
    bind(5, 'flags', 'uFlags');
    bind(6, 'text', 'uText');
    gl.uniform3f(this.u.uSel as WebGLUniformLocation, ...this.marks);
    const nl = this.nameLayout;
    gl.uniform1f(this.u.uTextOn as WebGLUniformLocation, nl ? 1 : 0);
    if (nl) {
      gl.uniform4f(this.u.uTA as WebGLUniformLocation, nl.ox, nl.oy, nl.ax, nl.ay);
      gl.uniform4f(this.u.uTB as WebGLUniformLocation, nl.t0, nl.t1, nl.cap, 0);
      gl.uniform1fv(this.u['uTC[0]'] as WebGLUniformLocation, nl.centre);
      gl.uniform1fv(this.u['uTH[0]'] as WebGLUniformLocation, nl.half);
    }
    gl.uniform2f(this.u.uMap as WebGLUniformLocation, this.w, this.h);
    gl.uniform2f(this.u.uCanvas as WebGLUniformLocation, this.canvas.width, this.canvas.height);
    gl.uniform3f(
      this.u.uView as WebGLUniformLocation,
      this.view.x,
      this.view.y,
      this.view.pxPerCell,
    );
    gl.uniform1f(this.u.uDpr as WebGLUniformLocation, this.dpr);
    gl.uniform1f(this.u.uFlagMode as WebGLUniformLocation, this.flagMode);
    gl.uniform1f(this.u.uRelief as WebGLUniformLocation, this.relief);
    gl.uniform1f(this.u.uHover as WebGLUniformLocation, this.hover);
    gl.uniform4fv(this.u.uBox as WebGLUniformLocation, this.boxes);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  destroy(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas.remove();
  }
}
