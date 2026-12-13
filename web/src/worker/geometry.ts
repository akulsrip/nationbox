import { outlines, smoothChain, traceChains } from '@nationbox/sim';
import type { GameState } from '@nationbox/sim';
import type { MapGeometry, Snapshot } from '../protocol';

export function snapshotOf(s: GameState): Snapshot {
  const { map, ...rest } = s;
  void map;
  return rest;
}

export function geometryOf(s: GameState): MapGeometry {
  const chains = traceChains(s.map);
  return {
    provinceLoops: s.map.provinces.map((p) => outlines(p.id, chains).map((l) => l.pts)),
    borders: chains.map((c) => ({
      pts: smoothChain(c.pts, c.closed),
      closed: c.closed,
      coast: c.coast,
      inside: c.inside,
      outside: c.outside,
    })),
  };
}
