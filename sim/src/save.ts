import { canonicalJson, hashData } from './core/serialize';
import { SCHEMA_VERSION } from './state/types';
import type { GameState } from './state/types';

/** Serialise the full game to canonical JSON text. */
export function saveState(state: GameState): string {
  return canonicalJson(state);
}

/** Restore a game from saved text. Throws on malformed or incompatible saves. */
export function loadState(text: string): GameState {
  const data: unknown = JSON.parse(text);
  if (typeof data !== 'object' || data === null) throw new Error('Save is not an object');
  const version = (data as { schemaVersion?: unknown }).schemaVersion;
  if (version !== SCHEMA_VERSION) {
    throw new Error(
      `Unsupported save version ${String(version)} (expected ${SCHEMA_VERSION}). ` +
        'Saves from other versions of the game cannot be loaded; start a new game.',
    );
  }
  return data as GameState;
}

/** Hash of the full game state, for determinism checks. */
export function stateHash(state: GameState): string {
  return hashData(state);
}
