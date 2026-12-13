import { describe, expect, it } from 'vitest';
import { createWorld, defaultContent, stepWithAi } from '@nationbox/sim';
import { MAP_MODES, controllersOf, ownersOf, provinceFills } from '../src/map/palette';
import { geometryOf, snapshotOf } from '../src/worker/geometry';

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
