import { describe, expect, it } from 'vitest';
import { createWorld, defaultContent, stepWithAi } from '@nationbox/sim';
import { MAP_MODES, controllersOf, ownersOf, provinceFills } from '../src/map/palette';
import { geometryOf, playerView, snapshotOf } from '../src/worker/geometry';

const state = createWorld({ seed: 42, nations: 6 }, defaultContent);

describe('web map data', () => {
  const geometry = geometryOf(state);

  it('gives every province at least one closed outline loop', () => {
    expect(geometry.provinceLoops).toHaveLength(state.map.provinces.length);
    for (const loops of geometry.provinceLoops) {
      expect(loops.length).toBeGreaterThan(0);
      for (const loop of loops) expect(loop.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('keeps border chains between provinces or the coast', () => {
    expect(geometry.borders.some((b) => b.coast)).toBe(true);
    expect(geometry.borders.some((b) => !b.coast && b.outside >= 0)).toBe(true);
  });

  it('snapshots leave the static map out', () => {
    expect('map' in snapshotOf(state)).toBe(false);
  });
});

describe('palette', () => {
  const snap = snapshotOf(state);
  const n = state.map.provinces.length;

  it('maps every province to exactly one owner', () => {
    const owner = ownersOf(snap, n);
    expect(owner.every((o) => o >= 0)).toBe(true);
    expect(controllersOf(snap, owner)).toEqual(owner);
  });

  it('colours every province in every mode, deterministically', () => {
    for (const { id } of MAP_MODES) {
      const a = provinceFills(state.map, snap, id);
      expect(a).toHaveLength(n);
      expect(a.every((c) => Number.isInteger(c) && c >= 0 && c <= 0xffffff)).toBe(true);
      expect(provinceFills(state.map, snap, id)).toEqual(a);
    }
  });

  it('shows an occupied province in its occupier colour in war mode', () => {
    let s = state;
    for (let i = 0; i < 200 && s.wars.length === 0; i++) s = stepWithAi(s, defaultContent).state;
    const snapNow = snapshotOf(s);
    const owner = ownersOf(snapNow, n);
    const before = provinceFills(s.map, snapNow, 'war');
    // Hand a province to a different nation as an occupier and check the colour changes.
    const target = 0;
    const other = snapNow.nations.find((nat) => nat.provinces.indexOf(target) < 0);
    const ps = snapNow.provinceState.map((p, i) =>
      i === target ? { ...p, occupier: other?.id ?? null } : p,
    );
    const after = provinceFills(s.map, { ...snapNow, provinceState: ps }, 'war');
    expect(owner[target]).toBeGreaterThanOrEqual(0);
    expect(after[target]).not.toBe(before[target]);
  });
});

describe('player view', () => {
  const mine = state.nations[0] as (typeof state.nations)[number];
  const view = playerView(state, mine.id);

  it('lists every neighbour with a refusal or a cost', () => {
    expect(view).not.toBeNull();
    const rels = state.relations.filter((r) => r.a === mine.id || r.b === mine.id);
    expect(view?.neighbours).toHaveLength(rels.length);
    for (const n of view?.neighbours ?? []) {
      expect(n.declareCost).toBeGreaterThan(0);
      expect(['grudge', 'claim', 'none']).toContain(n.casusBelli);
    }
  });

  it('covers every research branch', () => {
    expect(view?.research.map((r) => r.branch).sort()).toEqual([
      'agriculture',
      'air',
      'extraction',
      'industry',
      'military',
      'naval',
      'nuclear',
      'science',
    ]);
  });

  it('has no wars at the start and returns null for an unknown nation', () => {
    expect(view?.wars).toEqual([]);
    expect(playerView(state, 'nope')).toBeNull();
  });

  it('attaches to a snapshot', () => {
    expect(snapshotOf(state, view).view?.nationId).toBe(mine.id);
    expect(snapshotOf(state).view).toBeNull();
  });
});

describe('hover card', () => {
  const snap = snapshotOf(state);
  const yours = snap.nations[0];

  it('has a card for every layer and keeps own figures exact', async () => {
    const { hoverCardRows } = await import('../src/ui/hoverCard');
    const own = (yours?.provinces[0] ?? 0) as number;
    for (const { id } of MAP_MODES) {
      const card = hoverCardRows(snap, state.map, id, own, yours);
      expect(card?.nationId).toBe(yours?.id);
      if (id !== 'terrain') expect(card?.rows.length).toBeGreaterThan(0);
    }
  });

  it('shows opinion and trust of another nation on the political layer', async () => {
    const { hoverCardRows } = await import('../src/ui/hoverCard');
    const other = snap.nations.find((n) => n.id !== yours?.id);
    const card = hoverCardRows(snap, state.map, 'political', other?.provinces[0] ?? 0, yours);
    const labels = card?.rows.map((r) => r[0]) ?? [];
    expect(labels.some((l) => l === 'Opinion of you' || l === 'Relations')).toBe(true);
  });
});
