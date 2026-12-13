import type { Rng } from '../core/rng';
import { MinHeap } from './grid';
import { generateName, soundSetById, soundSets } from './names';
import type { SoundSet } from './names';
import type { WorldgenParams } from './params';
import type { Culture, Province } from './types';

/** Hops from `source` over land borders and sea links. */
function hops(provinces: readonly Province[], source: number): number[] {
  const dist = new Array<number>(provinces.length).fill(-1);
  dist[source] = 0;
  let frontier = [source];
  while (frontier.length > 0) {
    const next: number[] = [];
    for (const id of frontier) {
      const p = provinces[id] as Province;
      for (const n of [...p.neighbours.map((x) => x.id), ...p.seaLinks]) {
        if (dist[n] === -1) {
          dist[n] = (dist[id] as number) + 1;
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return dist;
}

/**
 * Worldgen step 8. Picks `count` sound sets, seeds one culture per set far apart, and spreads
 * them over the province graph (land borders cheap, sea links dear, with per-province noise), so
 * cultures form regions that ignore nation borders. Names provinces and cultures from the sound
 * sets. Mutates the provinces' `culture` and `name`.
 */
export function generateCultures(provinces: Province[], rng: Rng, p: WorldgenParams): Culture[] {
  const count = Math.min(p.cultures.count, soundSets.length, provinces.length);
  const order = soundSets.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [order[i], order[j]] = [order[j] as number, order[i] as number];
  }
  const chosen = order.slice(0, count);

  // Seeds: the first at random, each next as far as possible from the ones already chosen.
  const seeds = [rng.int(0, provinces.length - 1)];
  const nearest = hops(provinces, seeds[0] as number);
  while (seeds.length < count) {
    let best = -1;
    for (const pr of provinces) {
      if (seeds.includes(pr.id)) continue;
      if (best === -1 || (nearest[pr.id] as number) > (nearest[best] as number)) best = pr.id;
    }
    seeds.push(best);
    const d = hops(provinces, best);
    for (let i = 0; i < nearest.length; i++) {
      nearest[i] = Math.min(nearest[i] as number, d[i] as number);
    }
  }

  // Multi-source Dijkstra over the province graph.
  const noise = provinces.map(() => rng.range(0, p.cultures.spreadJitter));
  const cost = new Array<number>(provinces.length).fill(Infinity);
  const culture = new Array<number>(provinces.length).fill(-1);
  const heap = new MinHeap();
  seeds.forEach((s, c) => {
    cost[s] = 0;
    culture[s] = c;
    heap.push(0, s);
  });
  const done = new Array<boolean>(provinces.length).fill(false);
  while (heap.size > 0) {
    const top = heap.pop();
    if (!top) break;
    const id = top.item;
    if (done[id]) continue;
    done[id] = true;
    const pr = provinces[id] as Province;
    const edges = [
      ...pr.neighbours.map((n) => ({ id: n.id, cost: 1 })),
      ...pr.seaLinks.map((s) => ({ id: s, cost: p.cultures.seaSpreadCost })),
    ];
    for (const e of edges) {
      const c = (cost[id] as number) + e.cost + (noise[e.id] as number);
      if (c < (cost[e.id] as number)) {
        cost[e.id] = c;
        culture[e.id] = culture[id] as number;
        heap.push(c, e.id);
      }
    }
  }

  const usedCulture = new Set<string>();
  const usedPlace = new Set<string>();
  const cultures: Culture[] = chosen.map((setIndex, c) => {
    const set = soundSets[setIndex] as SoundSet;
    return {
      id: c,
      name: generateName(set, rng, 'demonym', usedCulture, p.cultures.nameAttempts),
      soundSet: set.id,
    };
  });
  for (const pr of provinces) {
    pr.culture = culture[pr.id] as number;
    const set = soundSetById((cultures[pr.culture] as Culture).soundSet);
    pr.name = generateName(set, rng, 'place', usedPlace, p.cultures.nameAttempts);
  }
  return cultures;
}
