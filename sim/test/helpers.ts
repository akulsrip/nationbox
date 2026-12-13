import { createWorld, defaultContent, stepWithAi } from '../src';
import type { GameState, TickLength } from '../src';

export function makeWorld(seed = 42, nations = 6, tickLength: TickLength = 'day'): GameState {
  return createWorld({ seed, nations, tickLength }, defaultContent);
}

export function run(state: GameState, ticks: number): GameState {
  let s = state;
  for (let i = 0; i < ticks; i++) s = stepWithAi(s).state;
  return s;
}
