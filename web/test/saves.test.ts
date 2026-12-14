import { describe, expect, it } from 'vitest';
import { createWorld, defaultContent, stateHash, stepWithAi } from '@nationbox/sim';
import type { GameState } from '@nationbox/sim';
import { packSave, unpackSave } from '../src/saves/format';
import type { SaveHeader } from '../src/saves/format';
import { AUTOSAVE_ID, memoryStorage } from '../src/saves/storage';

const header = (over: Partial<SaveHeader> = {}): SaveHeader => ({
  format: 'nationbox-save',
  version: 1,
  label: 'Test',
  savedAt: '2026-12-14T10:00:00.000Z',
  mode: 'regular',
  kind: 'manual',
  nationId: 'n001',
  nation: 'Testland',
  date: '1946-01-01',
  ...over,
});

function advance(state: GameState, ticks: number): GameState {
  let s = state;
  for (let i = 0; i < ticks; i++) s = stepWithAi(s, defaultContent).state;
  return s;
}

describe('save files', () => {
  const start = advance(createWorld({ seed: 11, nations: 5 }, defaultContent), 200);

  it('round-trips the exact game state', () => {
    const { header: h, state } = unpackSave(packSave(header(), start));
    expect(h.nation).toBe('Testland');
    expect(stateHash(state)).toBe(stateHash(start));
  });

  it('a loaded game continues exactly like the original', () => {
    const { state } = unpackSave(packSave(header(), start));
    expect(stateHash(advance(state, 120))).toBe(stateHash(advance(start, 120)));
  });

  it('rejects text that is not a save and saves from other versions', () => {
    expect(() => unpackSave('hello')).toThrow(/not a NationBox save/);
    expect(() => unpackSave('{"header":{"format":"other"},"state":{}}')).toThrow(/not a NationBox/);
    const old = packSave(header(), start).replace(/"schemaVersion":\d+/, '"schemaVersion":1');
    expect(() => unpackSave(old)).toThrow(/incompatible version/);
    const future = packSave(header({ version: 1 }), start).replace('"version":1', '"version":9');
    expect(() => unpackSave(future)).toThrow(/Unsupported save file version/);
  });
});

describe('save storage', () => {
  const small = (label: string, savedAt: string): string =>
    JSON.stringify({ header: header({ label, savedAt }), state: { schemaVersion: 20 } });

  it('lists newest first, loads, overwrites and removes', async () => {
    const storage = memoryStorage();
    await storage.save('a', small('older', '2026-12-14T09:00:00.000Z'));
    await storage.save(AUTOSAVE_ID, small('newer', '2026-12-14T11:00:00.000Z'));
    expect((await storage.list()).map((s) => s.label)).toEqual(['newer', 'older']);
    expect(JSON.parse(await storage.load('a')).header.label).toBe('older');
    await storage.save('a', small('older again', '2026-12-14T12:00:00.000Z'));
    expect((await storage.list()).map((s) => s.label)).toEqual(['older again', 'newer']);
    await storage.remove('a');
    expect(await storage.list()).toHaveLength(1);
    await expect(storage.load('a')).rejects.toThrow(/No such save/);
  });

  it('ignores records that are not save files', async () => {
    const storage = memoryStorage();
    await storage.save('junk', 'not json');
    expect(await storage.list()).toEqual([]);
  });
});
