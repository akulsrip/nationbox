import type { Nation } from '../state/types';

/** A human leads this nation: playing it, or absent with the AI standing in (multiplayer). */
export function humanRuledNation(nation: Nation): boolean {
  return !nation.aiControlled || nation.aiCover;
}
