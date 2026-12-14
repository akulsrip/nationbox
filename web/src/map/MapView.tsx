import { Application, Container, Graphics, Text, TilingSprite, Texture } from 'pixi.js';
import { useEffect, useRef, useState } from 'react';
import { defaultContent } from '@nationbox/sim';
import type { Stance, WorldMap } from '@nationbox/sim';
import type { MapGeometry, Snapshot } from '../protocol';
import {
  INK,
  OCEAN,
  PARCHMENT,
  controllersOf,
  nationColour,
  ownersOf,
  provinceFills,
} from './palette';
import { flagShapes, FLAG_RATIO } from './flag';
import { dragSources, frontArrows } from './arrows';
import { FINITE_LABELS } from './palette';
import type { MapMode } from './palette';

/** World units per map cell. */
const SCALE = 6;

interface Scene {
  app: Application;
  world: Container;
  fills: Graphics[];
  borders: Graphics;
  overlay: Graphics;
  arrows: Graphics;
  /** The arrow being dragged, if any. */
  preview: Graphics;
  nationTags: NationTag[];
  sea: Graphics;
  hover: Graphics;
  grain: TilingSprite;
  provinceLabels: Text[];
  fit: number;
  zoom: number;
  /** True once the user has panned or zoomed, so a resize no longer refits the map. */
  touched: boolean;
  /** What was last drawn, so unchanged layers are not redrawn on every snapshot. */
  drawn: { fills: string; borders: string; overlay: string; arrows: string };
}

interface NationTag {
  box: Container;
  text: Text;
  flag: Graphics;
  flagFor: string;
}

interface Props {
  map: WorldMap;
  geometry: MapGeometry;
  snap: Snapshot;
  mode: MapMode;
  selected: number | null;
  /** Nation index to outline as "yours" (or null). */
  yours: number | null;
  onSelect: (province: number | null) => void;
  /** Set the player's objective in a war by dragging an arrow on the map. */
  onOrder?: (warId: string, objective: number, stance: Stance) => void;
}

/** Paper grain: a small noise tile drawn over the whole map, fixed to the screen. */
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

export function MapView({ map, geometry, snap, mode, selected, yours, onSelect, onOrder }: Props) {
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
      await app.init({
        resizeTo: el,
        antialias: true,
        background: OCEAN,
        resolution: window.devicePixelRatio || 1,
        autoDensity: true,
      });
      if (cancelled) {
        app.destroy(true, { children: true });
        return;
      }
      el.appendChild(app.canvas);
      const world = new Container();
      app.stage.addChild(world);
      const sea = new Graphics();
      world.addChild(sea);
      const fills = map.provinces.map((_, i) => {
        const g = new Graphics();
        world.addChild(g);
        void i;
        return g;
      });
      const borders = new Graphics();
      const overlay = new Graphics();
      const arrows = new Graphics();
      const preview = new Graphics();
      const hover = new Graphics();
      const cities = new Graphics();
      world.addChild(borders, overlay, hover, cities, arrows, preview);
      for (const p of map.provinces) {
        cities
          .circle(
            (p.city.x + 0.5) * SCALE,
            (p.city.y + 0.5) * SCALE,
            2 + Math.min(3, p.population / 2),
          )
          .fill({ color: INK })
          .stroke({ width: 1, color: PARCHMENT });
      }
      const mapPx = map.width * SCALE;
      const label = (text: string, size: number, x: number, y: number, weight: string): Text => {
        const t = new Text({
          text,
          style: {
            fontFamily: '"Lora Variable", Georgia, serif',
            fontSize: size,
            fontWeight: weight as 'bold' | 'normal',
            fill: INK,
            stroke: { color: PARCHMENT, width: Math.max(2, size / 6), join: 'round' },
          },
          resolution: 2,
        });
        t.anchor.set(0.5);
        t.position.set(x, y);
        t.eventMode = 'none';
        world.addChild(t);
        return t;
      };
      const provinceLabels = map.provinces.map((p) =>
        label(
          p.name,
          mapPx / 120,
          (p.city.x + 0.5) * SCALE,
          (p.city.y + 0.5) * SCALE + mapPx / 90,
          'normal',
        ),
      );
      const nationTags: NationTag[] = snapRef.current.nations.map(() => {
        const text = label('', mapPx / 60, 0, 0, 'bold');
        text.style.letterSpacing = mapPx / 400;
        const box = new Container();
        const flag = new Graphics();
        world.removeChild(text);
        box.addChild(flag, text);
        box.eventMode = 'none';
        world.addChild(box);
        return { box, text, flag, flagFor: '' };
      });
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
        fills,
        borders,
        overlay,
        arrows,
        preview,
        nationTags,
        sea,
        hover,
        grain,
        provinceLabels,
        fit,
        zoom: 1,
        touched: false,
        drawn: { fills: '', borders: '', overlay: '', arrows: '' },
      };
      scene.current = s;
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
          hover.clear();
          if (at >= 0) {
            for (const loop of geometryRef.current.provinceLoops[at] ?? []) {
              hover
                .poly(flat(loop))
                .stroke({ width: 2, color: 0xffffff, alpha: 0.85, join: 'round' });
            }
          }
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
          onSelectRef.current(prov >= 0 ? prov : null);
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
        for (const t of s.provinceLabels) t.visible = s.zoom >= 2;
      };
      canvas.addEventListener('pointerdown', down);
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('pointerup', up);
      canvas.addEventListener('wheel', wheel, { passive: false });
      for (const t of provinceLabels) t.visible = false;
      cleanup = () => {
        observer.disconnect();
        canvas.removeEventListener('pointerdown', down);
        canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerup', up);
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
    const fills = provinceFills(map, snap, mode);
    const owner = ownersOf(snap, map.provinces.length);
    const control = controllersOf(snap, owner);
    const fillSig = fills.join(',');
    if (fillSig !== s.drawn.fills) {
      s.drawn.fills = fillSig;
      s.fills.forEach((g, i) => {
        g.clear();
        for (const loop of geometry.provinceLoops[i] ?? []) {
          g.poly(flat(loop)).fill({ color: fills[i] as number });
        }
      });
    }
    if (s.drawn.borders === '') {
      // Water lining: pale rings along the coast, thinning out to sea (drawn once; land covers the inner half).
      s.sea.clear();
      for (const [w, a] of [
        [34, 0.07],
        [22, 0.09],
        [12, 0.12],
        [5, 0.16],
      ] as const) {
        for (const c of geometry.borders) if (c.coast) s.sea.poly(flat(c.pts), c.closed);
        s.sea.stroke({ width: w, color: 0x8fb4cf, alpha: a, join: 'round', cap: 'round' });
      }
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
    const draw = (kind: 'thin' | 'national' | 'coast' | 'front'): void => {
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
      draw('thin');
      draw('national');
      draw('coast');
      if (mode === 'war') draw('front');
    }

    const overlaySig = `${selected}|${yours}|${(snap.nations[yours ?? -1]?.provinces ?? []).join(',')}`;
    if (overlaySig !== s.drawn.overlay) {
      s.drawn.overlay = overlaySig;
      s.overlay.clear();
      for (const p of snap.nations[yours ?? -1]?.provinces ?? []) {
        for (const loop of geometry.provinceLoops[p] ?? []) {
          s.overlay
            .poly(flat(loop))
            .stroke({ width: 2.4, color: 0x7cc4ff, alpha: 0.95, join: 'round' });
        }
      }
      if (selected !== null) {
        for (const loop of geometry.provinceLoops[selected] ?? []) {
          s.overlay.poly(flat(loop)).stroke({ width: 3.4, color: 0xf0b840, join: 'round' });
        }
      }
    }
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
    const mapPx = map.width * SCALE;
    s.nationTags.forEach((tag, i) => {
      const n = snap.nations[i];
      tag.text.text = (n?.name ?? '').toUpperCase();
      let x = 0;
      let y = 0;
      let w = 0;
      const pts: { x: number; y: number; w: number }[] = [];
      for (const id of n?.provinces ?? []) {
        const p = map.provinces[id] as WorldMap['provinces'][number];
        x += p.centre.x * p.population;
        y += p.centre.y * p.population;
        w += p.population;
        pts.push({ x: p.centre.x, y: p.centre.y, w: p.population });
      }
      if (w > 0) {
        const cx = x / w;
        const cy = y / w;
        tag.box.position.set(cx * SCALE, cy * SCALE);
        // Lay the name along the nation's longer axis (clamped so it stays readable).
        let sxx = 0;
        let syy = 0;
        let sxy = 0;
        for (const q of pts) {
          sxx += q.w * (q.x - cx) ** 2;
          syy += q.w * (q.y - cy) ** 2;
          sxy += q.w * (q.x - cx) * (q.y - cy);
        }
        const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
        const elong = Math.sqrt(Math.max(sxx, syy) / Math.max(1e-9, Math.min(sxx, syy)));
        tag.box.rotation = elong > 1.3 ? Math.max(-0.5, Math.min(0.5, angle)) : 0;
      }
      const size = (mapPx / 62) * (0.8 + Math.min(0.6, (n?.provinces.length ?? 0) / 30));
      tag.text.style.fontSize = size;
      if (n && tag.flagFor !== n.id) {
        tag.flagFor = n.id;
        tag.flag.clear();
        const fh = size * 0.9;
        const k = fh / 2;
        for (const sh of flagShapes(n.id)) {
          if (sh.kind === 'rect') tag.flag.rect(sh.x * k, sh.y * k, sh.w * k, sh.h * k);
          else if (sh.kind === 'circle') tag.flag.circle(sh.x * k, sh.y * k, sh.r * k);
          else tag.flag.poly(sh.pts.map((v) => v * k));
          tag.flag.fill({ color: sh.colour });
        }
        tag.flag.rect(0, 0, fh * FLAG_RATIO, fh).stroke({ width: 1, color: 0x2e2620 });
      }
      const fw = size * 0.9 * FLAG_RATIO;
      tag.flag.position.set(-(tag.text.width / 2) - fw - size * 0.3, -size * 0.45);
      tag.box.visible = mode === 'political' || mode === 'war';
    });
  }, [map, geometry, snap, mode, selected, yours, ready]);

  return (
    <div className="map-wrap">
      <div ref={host} className="map-host" data-testid="map" />
      <Legend mode={mode} />
    </div>
  );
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

function Legend({ mode }: { mode: MapMode }) {
  const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
  if (mode === 'resources') {
    return (
      <div className="legend">
        {FINITE_LABELS.map(({ key, label, colour }) => (
          <div key={key}>
            <i style={{ background: hex(colour) }} />
            {label}
          </div>
        ))}
        <div className="muted">paler = poor in finite resources, greener = more food</div>
      </div>
    );
  }
  if (mode === 'ideology') {
    return (
      <div className="legend">
        {defaultContent.ideologies.map((i) => (
          <div key={i.id}>
            <i style={{ background: hex(Number(i.color)) }} />
            {i.name}
          </div>
        ))}
        <div className="muted">Each nation is coloured by its ideology</div>
      </div>
    );
  }
  const text: Partial<Record<MapMode, string>> = {
    intel: 'Bluer = better intelligence on that nation (your own is fully known)',
    unrest: 'Redder = more separatist unrest (real value, not the visible part)',
    war: 'Red line = front. Dark tint = held by an enemy. Blue arrow = your offensive; drag from a front province of yours into an enemy province to aim it. Other arrows show enemy offensives you have good intel on.',
    culture: 'One colour per culture',
    terrain: 'Province terrain, shaded by elevation',
  };
  const t = text[mode];
  return t ? <div className="legend muted">{t}</div> : null;
}
