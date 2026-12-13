import {
  createWorld,
  defaultContent,
  defaultProvinceCount,
  generateWorld,
  stepWithAi,
} from '../src';
import type { GameState, TickEvent, TickLength, WorldMap } from '../src';

const mapCache = new Map<string, WorldMap>();

/** Maps are deterministic and never modified, so tests can share generated ones. */
function mapFor(seed: number, provinces: number): WorldMap {
  const key = `${seed}:${provinces}`;
  let map = mapCache.get(key);
  if (!map) {
    map = generateWorld({ seed, provinces }).map;
    mapCache.set(key, map);
  }
  return map;
}

export function makeWorld(seed = 42, nations = 6, tickLength: TickLength = 'day'): GameState {
  const map = mapFor(seed, defaultProvinceCount(nations));
  return createWorld({ seed, nations, tickLength, map }, defaultContent);
}

export function run(state: GameState, ticks: number): GameState {
  let s = state;
  for (let i = 0; i < ticks; i++) s = stepWithAi(s).state;
  return s;
}

/** Only the rejected-action events (resignations and other events are not failures). */
export function rejections(events: readonly TickEvent[]): { reason: string }[] {
  return events.flatMap((e) => (e.type === 'actionRejected' ? [e] : []));
}
