import { describe, expect, it } from 'vitest';
import { loadState, saveState, stateHash } from '../src';
import { makeWorld, run } from './helpers';

const YEAR = 365;

describe('determinism', () => {
  it('same seed and inputs give an identical final state (3 years, daily ticks)', () => {
    const a = run(makeWorld(7), 3 * YEAR);
    const b = run(makeWorld(7), 3 * YEAR);
    expect(stateHash(a)).toBe(stateHash(b));
    expect(a).toEqual(b);
  });

  it('is deterministic in week mode too', () => {
    const a = run(makeWorld(7, 6, 'week'), 156);
    const b = run(makeWorld(7, 6, 'week'), 156);
    expect(stateHash(a)).toBe(stateHash(b));
  });

  it('different seeds diverge', () => {
    expect(stateHash(run(makeWorld(1), 200))).not.toBe(stateHash(run(makeWorld(2), 200)));
  });

  it('world generation is deterministic and varies with the seed', () => {
    expect(stateHash(makeWorld(5))).toBe(stateHash(makeWorld(5)));
    expect(stateHash(makeWorld(5))).not.toBe(stateHash(makeWorld(6)));
  });
});

describe('save and load', () => {
  it('a mid-game save/load round trip then continuing matches an uninterrupted run', () => {
    const uninterrupted = run(makeWorld(11), 4 * YEAR);

    const midway = run(makeWorld(11), 2 * YEAR + 123);
    const restored = loadState(saveState(midway));
    expect(stateHash(restored)).toBe(stateHash(midway));
    const resumed = run(restored, 4 * YEAR - (2 * YEAR + 123));

    expect(stateHash(resumed)).toBe(stateHash(uninterrupted));
    expect(resumed).toEqual(uninterrupted);
  });

  it('save text is canonical (stable under re-save)', () => {
    const s = run(makeWorld(3), 100);
    const text = saveState(s);
    expect(saveState(loadState(text))).toBe(text);
  });

  it('rejects saves with the wrong schema version', () => {
    const s = JSON.parse(saveState(makeWorld(3))) as Record<string, unknown>;
    s['schemaVersion'] = 999;
    expect(() => loadState(JSON.stringify(s))).toThrow(/version/);
  });
});
