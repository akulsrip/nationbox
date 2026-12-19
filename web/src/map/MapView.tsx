import { Application, Container, Graphics, Text, TilingSprite, Texture } from 'pixi.js';
import { useEffect, useRef, useState } from 'react';
import type { Stance, WorldMap } from '@nationbox/sim';
import type { MapGeometry, Snapshot } from '../protocol';
import { INK, PARCHMENT, controllersOf, nationColour, ownersOf, provinceFills } from './palette';
import { HoverCardView } from '../ui/HoverCardView';
import { LandLayer } from './landLayer';
import { NationLabels } from './nationLabels';
import { rivers } from './rivers';
import { seaNames } from './seaNames';
import { dragSources, frontArrows } from './arrows';
import type { MapMode } from './palette';
import type { MapTool } from './tools';

/** World units per map cell. */
const SCALE = 6;

interface Scene {
  app: Application;
  world: Container;
  land: LandLayer;
  labels: NationLabels;
  /** Nation index per province, for the hover shading. */
  owner: number[];
  /** Selected province, hovered province and your nation, outlined by the land shader. */
  marks: { selected: number; hovered: number; yours: number };
  borders: Graphics;
  overlay: Graphics;
  rings: Graphics;
  buildMarks: Container;
  arrows: Graphics;
  /** The arrow being dragged, if any. */
  preview: Graphics;
  hover: Graphics;
  grain: TilingSprite;
  capitals: Container;
  cityLayer: Container;
  unit: number;
  capSig: string;
  fit: number;
  zoom: number;
  /** True once the user has panned or zoomed, so a resize no longer refits the map. */
  touched: boolean;
  /** What was last drawn, so unchanged layers are not redrawn on every snapshot. */
  drawn: {
    fills: string;
    borders: string;
    overlay: string;
    arrows: string;
    rings: string;
    marks: string;
  };
}

interface Props {
  map: WorldMap;
  geometry: MapGeometry;
  snap: Snapshot;
  mode: MapMode;
  selected: number | null;
  /** Nation index to outline as "yours" (or null). */
  yours: number | null;
  /** The active map tool, if any: recolours provinces, draws rings and takes clicks. */
  tool?: MapTool | null;
  onSelect: (province: number | null) => void;
  /** Set the player's objective in a war by dragging an arrow on the map. */
  onOrder?: (warId: string, objective: number, stance: Stance) => void;
}

/** Paper grain: a small noise tile drawn over the whole map, fixed to the screen. */
/** City dots and stars grow only slowly when zooming in, so they stay small markers. */
function markScale(zoom: number): number {
  return 1 / Math.pow(Math.max(1, zoom), 0.75);
}

function grainTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() < 0.5 ? 0 : 255;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = Math.random() * 40;
    }
    ctx.putImageData(img, 0, 0);
  }
  return Texture.from(c);
}

const flat = (pts: { x: number; y: number }[]): number[] =>
  pts.flatMap((p) => [p.x * SCALE, p.y * SCALE]);

export function MapView({
  map,
  geometry,
  snap,
  mode,
  selected,
  yours,
  tool = null,
  onSelect,
  onOrder,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene | null>(null);
  const [ready, setReady] = useState(0);
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onOrderRef = useRef(onOrder);
  onOrderRef.current = onOrder;
  const geometryRef = useRef(geometry);
  geometryRef.current = geometry;
  const [hoverAt, setHoverAt] = useState<{ province: number; x: number; y: number } | null>(null);
  const hoverRef = useRef(setHoverAt);
  hoverRef.current = setHoverAt;
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  // Build the scene once per world.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    const app = new Application();
    let cleanup = (): void => {};
    void (async () => {
      await document.fonts?.load('700 20px "Lora Variable"').catch(() => []);
      await document.fonts?.load('900 40px "Archivo Variable"').catch(() => []);
      await app.init({
        resizeTo: el,
        antialias: true,
        backgroundAlpha: 0,
        resolution: window.devicePixelRatio || 1,
        autoDensity: true,
      });
      if (cancelled) {
        app.destroy(true, { children: true });
        return;
      }
      const land = new LandLayer(map);
      const labels = new NationLabels();
      el.appendChild(land.canvas);
      app.canvas.style.position = 'absolute';
      app.canvas.style.inset = '0';
      el.appendChild(app.canvas);
      el.appendChild(labels.root);
      const world = new Container();
      app.stage.addChild(world);
      const borders = new Graphics();
      const overlay = new Graphics();
      const rings = new Graphics();
      const arrows = new Graphics();
      const buildMarks = new Container();
      buildMarks.eventMode = 'none';
      const preview = new Graphics();
      const hover = new Graphics();
      const riverGfx = new Graphics();
      riverGfx.eventMode = 'none';
      world.addChild(borders, overlay, riverGfx, hover, rings, buildMarks, arrows, preview);
      const mapPx = map.width * SCALE;
      {
        const segs = rivers(map);
        for (const size of [1, 2, 3]) {
          for (const g of segs) {
            if (g.size !== size) continue;
            riverGfx.moveTo(g.x1 * SCALE, g.y1 * SCALE).lineTo(g.x2 * SCALE, g.y2 * SCALE);
          }
          riverGfx.stroke({
            width: 0.5 + size * 0.5,
            color: 0x5d7f95,
            alpha: 0.55,
            cap: 'round',
            join: 'round',
          });
        }
      }
      labels.setSeas(seaNames(map));
      // City dots in three sizes by population (terciles); capitals get a star on top.
      const pops = map.provinces.map((p) => p.population).sort((x, y) => x - y);
      const lo = pops[Math.floor(pops.length / 3)] ?? 0;
      const hi = pops[Math.floor((pops.length * 2) / 3)] ?? 0;
      const unit = mapPx / 360;
      const cityLayer = new Container();
      cityLayer.eventMode = 'none';
      for (const p of map.provinces) {
        const r = unit * (p.population >= hi ? 2.6 : p.population >= lo ? 1.9 : 1.3);
        const g = new Graphics()
          .circle(0, 0, r)
          .fill({ color: INK })
          .stroke({ width: Math.max(1, unit * 0.4), color: PARCHMENT });
        g.position.set((p.city.x + 0.5) * SCALE, (p.city.y + 0.5) * SCALE);
        cityLayer.addChild(g);
      }
      const capitals = new Container();
      capitals.eventMode = 'none';
      world.addChild(cityLayer, capitals);
      const grain = new TilingSprite({
        texture: grainTexture(),
        width: app.screen.width,
        height: app.screen.height,
      });
      grain.alpha = 0.35;
      grain.eventMode = 'none';
      app.stage.addChild(grain);
      app.renderer.on('resize', (w: number, h: number) => {
        grain.width = w;
        grain.height = h;
      });
      const fit =
        Math.min(app.screen.width / mapPx, app.screen.height / (map.height * SCALE)) * 0.96;
      world.scale.set(fit);
      world.position.set(
        (app.screen.width - mapPx * fit) / 2,
        (app.screen.height - map.height * SCALE * fit) / 2,
      );
      const s: Scene = {
        app,
        world,
        land,
        labels,
        owner: [],
        marks: { selected: -1, hovered: -1, yours: -1 },
        borders,
        overlay,
        rings,
        buildMarks,
        arrows,
        preview,
        hover,
        grain,
        capitals,
        cityLayer,
        unit,
        capSig: '',
        fit,
        zoom: 1,
        touched: false,
        drawn: { fills: '', borders: '', overlay: '', arrows: '', rings: '', marks: '' },
      };
      scene.current = s;
      const syncView = (): void => {
        const dpr = app.renderer.resolution;
        land.resize(app.screen.width, app.screen.height, dpr);
        const px = world.scale.x * SCALE;
        land.setView({ x: world.position.x, y: world.position.y, pxPerCell: px });
        labels.setView({ x: world.position.x, y: world.position.y, pxPerCell: px }, s.zoom);
        land.draw();
      };
      app.ticker.add(syncView);
      const refit = (): void => {
        const f =
          Math.min(app.screen.width / mapPx, app.screen.height / (map.height * SCALE)) * 0.96;
        s.fit = f;
        s.zoom = 1;
        world.scale.set(f);
        world.position.set(
          (app.screen.width - mapPx * f) / 2,
          (app.screen.height - map.height * SCALE * f) / 2,
        );
      };
      // Pixi only watches the window; watch the element too (the side panel changes its width).
      const observer = new ResizeObserver(() => app.resize());
      observer.observe(el);
      app.renderer.on('resize', () => {
        if (!s.touched) refit();
      });

      // Pan with drag, zoom with the wheel, select with a click.
      const canvas = app.canvas;
      let drag: { x: number; y: number; moved: number } | null = null;
      /** An arrow being drawn from one of the player's front provinces. */
      let arrow: { source: number; options: { warId: string; targets: number[] }[] } | null = null;
      const provinceAt = (e: PointerEvent): number => {
        const r = canvas.getBoundingClientRect();
        const cx = Math.floor((e.clientX - r.left - world.position.x) / world.scale.x / SCALE);
        const cy = Math.floor((e.clientY - r.top - world.position.y) / world.scale.y / SCALE);
        return cx >= 0 && cy >= 0 && cx < map.width && cy < map.height
          ? (map.cellProvince[cy * map.width + cx] as number)
          : -1;
      };
      const down = (e: PointerEvent): void => {
        drag = { x: e.clientX, y: e.clientY, moved: 0 };
        hoverRef.current(null);
        canvas.setPointerCapture(e.pointerId);
        arrow = null;
        if (modeRef.current === 'war' && onOrderRef.current) {
          const at = provinceAt(e);
          const options = dragSources(map, snapRef.current).filter((o) => o.province === at);
          if (options.length > 0) arrow = { source: at, options };
        }
      };
      const move = (e: PointerEvent): void => {
        if (!drag) {
          const at = provinceAt(e);
          const who = at >= 0 ? (s.owner[at] ?? -1) : -1;
          const box = canvas.getBoundingClientRect();
          hoverRef.current(
            at >= 0 ? { province: at, x: e.clientX - box.left, y: e.clientY - box.top } : null,
          );
          land.setHover(who);
          labels.setHover(who);
          s.marks.hovered = at;
          land.setMarks(s.marks.selected, at, s.marks.yours);
          return;
        }
        if (arrow) {
          drag.moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y);
          drag.x = e.clientX;
          drag.y = e.clientY;
          const r = canvas.getBoundingClientRect();
          const px = (e.clientX - r.left - world.position.x) / world.scale.x;
          const py = (e.clientY - r.top - world.position.y) / world.scale.y;
          const from = map.provinces[arrow.source] as WorldMap['provinces'][number];
          const hit = provinceAt(e);
          const ok = arrow.options.some((o) => o.targets.includes(hit));
          s.preview.clear();
          drawArrow(
            s.preview,
            (from.city.x + 0.5) * SCALE,
            (from.city.y + 0.5) * SCALE,
            px,
            py,
            ok ? 0x1f4e79 : 0x8a8070,
            0.8,
          );
          return;
        }
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        drag.moved += Math.abs(dx) + Math.abs(dy);
        if (drag.moved >= 5) s.touched = true;
        drag.x = e.clientX;
        drag.y = e.clientY;
        world.position.set(world.position.x + dx, world.position.y + dy);
      };
      const up = (e: PointerEvent): void => {
        if (arrow && drag && drag.moved >= 5) {
          const hit = provinceAt(e);
          const o = arrow.options.find((x) => x.targets.includes(hit));
          const war = snapRef.current.wars.find((w) => w.id === o?.warId);
          const you = snapRef.current.view?.nationId;
          if (o && war && onOrderRef.current) {
            const mine = war.attacker === you ? war.orders.attacker : war.orders.defender;
            onOrderRef.current(o.warId, hit, mine.stance);
          }
        } else if (drag && drag.moved < 5) {
          const prov = provinceAt(e);
          if (toolRef.current && prov >= 0) toolRef.current.onClick(prov);
          else onSelectRef.current(prov >= 0 ? prov : null);
        }
        s.preview.clear();
        arrow = null;
        drag = null;
      };
      const wheel = (e: WheelEvent): void => {
        e.preventDefault();
        const r = canvas.getBoundingClientRect();
        const mx = e.clientX - r.left;
        const my = e.clientY - r.top;
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        s.touched = true;
        const next = Math.min(s.fit * 12, Math.max(s.fit * 0.7, world.scale.x * factor));
        const k = next / world.scale.x;
        world.position.set(mx - (mx - world.position.x) * k, my - (my - world.position.y) * k);
        world.scale.set(next);
        s.zoom = next / s.fit;
        const mk = markScale(s.zoom);
        for (const c of s.cityLayer.children) c.scale.set(mk);
        for (const c of s.capitals.children) c.scale.set(mk);
        for (const c of s.buildMarks.children) c.scale.set(mk);
      };
      canvas.addEventListener('pointerdown', down);
      canvas.addEventListener('pointermove', move);
      const leave = (): void => {
        hoverRef.current(null);
        land.setHover(-1);
        labels.setHover(-1);
        s.marks.hovered = -1;
        land.setMarks(s.marks.selected, -1, s.marks.yours);
      };
      canvas.addEventListener('pointerup', up);
      canvas.addEventListener('pointerleave', leave);
      canvas.addEventListener('wheel', wheel, { passive: false });
      cleanup = () => {
        observer.disconnect();
        canvas.removeEventListener('pointerdown', down);
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerup', up);
        canvas.removeEventListener('pointerleave', leave);
        land.destroy();
        labels.root.remove();
        canvas.removeEventListener('wheel', wheel);
      };
      setReady((r) => r + 1);
    })();
    return () => {
      cancelled = true;
      cleanup();
      if (scene.current?.app === app) {
        scene.current = null;
        app.destroy(true, { children: true });
      }
    };
  }, [map]);

  // Redraw colours, borders and highlights when the state, mode or selection changes.
  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    const fills = tool ? tool.tint : provinceFills(map, snap, mode);
    const owner = ownersOf(snap, map.provinces.length);
    const control = controllersOf(snap, owner);
    s.owner = owner;
    const dataSig = `${tool?.id ?? ''}|${mode}|${fills.join(',')}|${owner.join(',')}|${control.join(',')}`;
    if (dataSig !== s.drawn.fills) {
      s.drawn.fills = dataSig;
      s.land.setData({
        fills,
        owner,
        control,
        nationIds: snap.nations.map((n) => n.id),
        flags: mode === 'political' && !tool,
        relief: mode === 'terrain' ? 2 : 1,
      });
      s.land.setNames(snap.nations.map((n) => n.name));
      const capSig = snap.nations.map((n) => n.capital).join(',');
      if (capSig !== s.capSig) {
        s.capSig = capSig;
        s.capitals.removeChildren().forEach((c) => c.destroy());
        for (const n of snap.nations) {
          if (n.defunct) continue;
          const p = map.provinces[n.capital];
          if (!p) continue;
          const R = s.unit * 5;
          const pts: number[] = [];
          for (let k = 0; k < 10; k++) {
            const rr = k % 2 === 0 ? R : R * 0.42;
            const ang = -Math.PI / 2 + (k * Math.PI) / 5;
            pts.push(Math.cos(ang) * rr, Math.sin(ang) * rr);
          }
          const star = new Graphics()
            .poly(pts)
            .fill({ color: INK })
            .stroke({ width: Math.max(1, s.unit * 0.5), color: PARCHMENT });
          star.position.set((p.city.x + 0.5) * SCALE, (p.city.y + 0.5) * SCALE);
          star.scale.set(markScale(s.zoom));
          s.capitals.addChild(star);
        }
      }
      s.labels.setNations(
        snap.nations.map((n, i) => {
          const bb = s.land.bounds[i] ?? { cx: 0, cy: 0, w: 0, h: 0 };
          return { name: n.defunct ? '' : n.name, ...bb, size: n.provinces.length };
        }),
      );
    }
    const atWar = (a: number, b: number): boolean => {
      const x = snap.nations[a]?.id;
      const y = snap.nations[b]?.id;
      return snap.wars.some(
        (w) => (w.attacker === x && w.defender === y) || (w.attacker === y && w.defender === x),
      );
    };
    const borderSig = `${mode}|${owner.join(',')}|${control.join(',')}|${snap.wars.length}`;
    const redrawBorders = borderSig !== s.drawn.borders;
    s.drawn.borders = borderSig;
    if (redrawBorders) s.borders.clear();
    const draw = (kind: 'front'): void => {
      for (const c of geometry.borders) {
        const a = owner[c.inside] as number;
        const b = c.outside >= 0 ? (owner[c.outside] as number) : -1;
        const ca = control[c.inside] as number;
        const cb = c.outside >= 0 ? (control[c.outside] as number) : -1;
        const isFront = mode === 'war' && c.outside >= 0 && ca !== cb && atWar(ca, cb);
        const k = c.coast ? 'coast' : isFront ? 'front' : a !== b ? 'national' : 'thin';
        if (k !== kind) continue;
        s.borders.poly(flat(c.pts), c.closed);
      }
      const style = {
        thin: { width: 0.9, color: 0x6b5f50, alpha: 0.6 },
        national: { width: 2.2, color: 0x2e2620, alpha: 1 },
        coast: { width: 1.6, color: 0x16222e, alpha: 1 },
        front: { width: 3.4, color: 0xb03a2e, alpha: 1 },
      }[kind];
      s.borders.stroke({ ...style, join: 'round', cap: 'round' });
    };
    if (redrawBorders) {
      if (mode === 'war') draw('front');
    }

    const ringSig = tool
      ? tool.rings.map((r) => `${r.province}:${r.fraction.toFixed(3)}${r.paused}`).join('|')
      : '';
    if (ringSig !== s.drawn.rings) {
      s.drawn.rings = ringSig;
      s.rings.clear();
      for (const r of tool?.rings ?? []) {
        const p = map.provinces[r.province];
        if (!p) continue;
        const x = (p.city.x + 0.5) * SCALE;
        const y = (p.city.y + 0.5) * SCALE;
        s.rings.circle(x, y, 11).stroke({ width: 4, color: 0x10161d, alpha: 0.75 });
        if (r.fraction > 0.01) {
          s.rings
            .moveTo(x, y - 11)
            .arc(x, y, 11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, r.fraction))
            .stroke({ width: 4, color: r.paused ? 0x8d8d8d : 0xf0b840, cap: 'round' });
        }
      }
    }
    const markSig = tool?.marks
      ? tool.marks.map((m) => `${m.province}:${m.kind}:${m.level}`).join('|')
      : '';
    if (markSig !== s.drawn.marks) {
      s.drawn.marks = markSig;
      s.buildMarks.removeChildren().forEach((c) => c.destroy({ children: true }));
      for (const m of tool?.marks ?? []) {
        const p = map.provinces[m.province];
        if (!p) continue;
        const g = new Container();
        g.addChild(buildIcon(m.kind, s.unit));
        const t = new Text({
          text: `${m.level}/${m.max}`,
          style: {
            fontFamily: 'Archivo Variable, sans-serif',
            fontWeight: '800',
            fontSize: s.unit * 5.5,
            fill: m.level >= m.max ? 0x2e7d32 : m.level > 0 ? INK : 0x6b5f4a,
            stroke: { color: PARCHMENT, width: s.unit * 1.4 },
          },
        });
        t.anchor.set(0, 0.5);
        t.position.set(s.unit * 4.2, 0);
        g.addChild(t);
        g.position.set(
          (p.city.x + 0.5) * SCALE - s.unit * 5,
          (p.city.y + 0.5) * SCALE + s.unit * 9,
        );
        g.scale.set(markScale(s.zoom));
        s.buildMarks.addChild(g);
      }
    }
    s.marks.selected = selected ?? -1;
    s.marks.yours = yours ?? -1;
    s.land.setMarks(s.marks.selected, s.marks.hovered, s.marks.yours);
    const list = mode === 'war' ? frontArrows(map, snap) : [];
    const arrowSig = list.map((a) => `${a.warId}:${a.nation}:${a.from}>${a.to}`).join('|');
    if (arrowSig !== s.drawn.arrows) {
      s.drawn.arrows = arrowSig;
      s.arrows.clear();
      for (const a of list) {
        const f = map.provinces[a.from] as WorldMap['provinces'][number];
        const t = map.provinces[a.to] as WorldMap['provinces'][number];
        drawArrow(
          s.arrows,
          (f.city.x + 0.5) * SCALE,
          (f.city.y + 0.5) * SCALE,
          (t.city.x + 0.5) * SCALE,
          (t.city.y + 0.5) * SCALE,
          a.own ? 0x1f4e79 : nationColour(a.nation),
          a.own ? 1 : 0.85,
        );
      }
    }
  }, [map, geometry, snap, mode, selected, yours, ready, tool]);

  return (
    <div className="map-wrap">
      <div ref={host} className="map-host" data-testid="map" />
      {hoverAt && (
        <HoverCardView
          key={hoverAt.province}
          snap={snap}
          map={map}
          mode={mode}
          province={hoverAt.province}
          yours={yours}
          extra={tool?.hoverRows(hoverAt.province) ?? null}
          exclusive={tool?.exclusive ?? false}
          title={tool?.hoverTitle?.(hoverAt.province)}
          x={hoverAt.x}
          y={hoverAt.y}
        />
      )}
    </div>
  );
}

/** A small building icon (farm, mine, factory), about 8 units wide, centred on the origin. */
function buildIcon(kind: 'farm' | 'mine' | 'factory', u: number): Graphics {
  const g = new Graphics();
  const stroke = { width: Math.max(1, u * 0.45), color: PARCHMENT };
  if (kind === 'farm') {
    // A barn: box with a pitched roof.
    g.poly([-3, 3, -3, -1, 0, -3.6, 3, -1, 3, 3].map((v) => v * u))
      .fill({ color: 0x8a5a2b })
      .stroke(stroke);
    g.rect(-1 * u, 0.6 * u, 2 * u, 2.4 * u).fill({ color: 0xf0e2c0 });
  } else if (kind === 'mine') {
    // A hill with a dark tunnel mouth.
    g.poly([-3.6, 3, -1, -3, 0.6, -1, 1.8, -2.2, 3.6, 3].map((v) => v * u))
      .fill({ color: 0x5b6670 })
      .stroke(stroke);
    g.poly([-1, 3, -1, 0.8, 0.2, -0.4, 1.4, 0.8, 1.4, 3].map((v) => v * u)).fill({
      color: 0x1c2228,
    });
  } else {
    // A factory: low hall with a saw-tooth roof and a chimney.
    g.poly(
      [-3.6, 3, -3.6, -0.6, -1.8, -2, -1.8, -0.6, 0, -2, 0, -0.6, 1.8, -2, 1.8, 3].map(
        (v) => v * u,
      ),
    )
      .fill({ color: 0x4a5560 })
      .stroke(stroke);
    g.rect(2 * u, -3.6 * u, 1.4 * u, 6.6 * u)
      .fill({ color: 0x2f3841 })
      .stroke(stroke);
  }
  return g;
}

/** A thick line with an arrowhead, in world units. */
function drawArrow(
  g: Graphics,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  colour: number,
  alpha: number,
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const ux = dx / len;
  const uy = dy / len;
  const head = Math.min(len * 0.5, 22);
  const bx = x2 - ux * head;
  const by = y2 - uy * head;
  g.moveTo(x1, y1).lineTo(bx, by).stroke({ width: 5, color: colour, alpha, cap: 'round' });
  g.poly([
    x2,
    y2,
    bx - uy * head * 0.55,
    by + ux * head * 0.55,
    bx + uy * head * 0.55,
    by - ux * head * 0.55,
  ]).fill({
    color: colour,
    alpha,
  });
}
