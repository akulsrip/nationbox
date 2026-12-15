import { loadState, saveState } from '@nationbox/sim';
import type { GameState } from '@nationbox/sim';

/**
 * One save file. The same JSON is what the browser stores, what Export downloads and what a future
 * desktop build would write to a save folder, so a save moves between all of them unchanged.
 */
export const SAVE_FORMAT = 'nationbox-save';
export const SAVE_FILE_VERSION = 1;

export interface SaveHeader {
  format: typeof SAVE_FORMAT;
  version: typeof SAVE_FILE_VERSION;
  label: string;
  /** Wall-clock time of the save (ISO text), for display only. */
  savedAt: string;
  /** Permanent (ironman) games keep one slot and cannot be loaded back. */
  mode: 'regular' | 'permanent';
  kind: 'manual' | 'autosave';
  nationId: string;
  nation: string;
  /** In-game date, for display. */
  date: string;
  /** Multiplayer saves (written by the host): the room and its seats, so players get them back. */
  multiplayer?: SavedRoom;
}

/** The seats of a multiplayer room, kept in its save file. */
export interface SavedRoom {
  room: string;
  players: { id: string; name: string; nationId: string | null }[];
}

export interface SaveMeta extends SaveHeader {
  id: string;
  bytes: number;
}

/** The text of a save file for the given header and state. */
export function packSave(header: SaveHeader, state: GameState): string {
  return `{"header":${JSON.stringify(header)},"state":${saveState(state)}}`;
}

/** Parse and check a save file. Throws a readable error for anything that is not a usable save. */
export function unpackSave(text: string): { header: SaveHeader; state: GameState } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This is not a NationBox save file.');
  }
  const obj = data as { header?: Partial<SaveHeader>; state?: unknown } | null;
  if (!obj || obj.header?.format !== SAVE_FORMAT || typeof obj.state !== 'object') {
    throw new Error('This is not a NationBox save file.');
  }
  if (obj.header.version !== SAVE_FILE_VERSION) {
    throw new Error(`Unsupported save file version ${String(obj.header.version)}.`);
  }
  let state: GameState;
  try {
    state = loadState(JSON.stringify(obj.state));
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    throw new Error(`This save is from an incompatible version of the game. ${why}`, { cause: e });
  }
  return { header: obj.header as SaveHeader, state };
}

/** Read just the header of a save file's text (cheap enough for listings). */
export function headerOf(text: string): SaveHeader | null {
  try {
    const h = (JSON.parse(text) as { header?: SaveHeader }).header;
    return h?.format === SAVE_FORMAT ? h : null;
  } catch {
    return null;
  }
}
