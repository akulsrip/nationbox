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
    float stripe = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / (5.0 * uDpr)));
    float hov = (owner > 0.5 && abs(owner - 1.0 - uHover) < 0.5) ? 1.0 : 0.0;
    float band = 1.0 - smoothstep(0.0, 5.0, d);
    col = mix(col, INK, stripe * mix(0.5 * band, 0.42, hov));
    col *= 1.0 - hov * 0.5 * (1.0 - smoothstep(0.0, 7.0, d));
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

export class LandLayer {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private tex: Record<'id' | 'prov' | 'dist' | 'sea' | 'elev' | 'flags', WebGLTexture>;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private w: number;
  private h: number;
  private landCells: Uint8Array;
  private seaDist: Uint8Array;
  private view: View = { x: 0, y: 0, pxPerCell: 1 };
  private hover = -1;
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
      this.dirty = true;
    }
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
