import { describe, expect, it } from 'vitest';
import { Rng, hashString } from '../src';

describe('Rng', () => {
  it('is deterministic for the same seed parts', () => {
    const a = Rng.fromSeed('x', 1);
    const b = Rng.fromSeed('x', 1);
    for (let i = 0; i < 100; i++) expect(a.nextU32()).toBe(b.nextU32());
  });

  it('differs for different seeds', () => {
    expect(Rng.fromSeed('x', 1).nextU32()).not.toBe(Rng.fromSeed('x', 2).nextU32());
  });

  it('matches a pinned sequence (guards against accidental algorithm changes)', () => {
    const r = Rng.fromSeed('pinned');
    expect([r.nextU32(), r.nextU32(), r.nextU32()]).toMatchInlineSnapshot(`
      [
        1721798926,
        2983564666,
        1485146508,
      ]
    `);
  });

  it('can be resumed from its saved state', () => {
    const a = Rng.fromSeed('resume');
    for (let i = 0; i < 10; i++) a.next();
    const b = new Rng(a.state());
    for (let i = 0; i < 50; i++) expect(b.next()).toBe(a.next());
  });

  it('produces floats in [0,1) and ints within range', () => {
    const r = Rng.fromSeed('ranges');
    for (let i = 0; i < 10000; i++) {
      const f = r.next();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      const n = r.int(3, 7);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(7);
    }
  });

  it('has a roughly uniform mean', () => {
    const r = Rng.fromSeed('uniform');
    let total = 0;
    for (let i = 0; i < 20000; i++) total += r.next();
    expect(total / 20000).toBeGreaterThan(0.48);
    expect(total / 20000).toBeLessThan(0.52);
  });
});

describe('hashString', () => {
  it('is stable and sensitive to input', () => {
    expect(hashString('abc')).toBe(hashString('abc'));
    expect(hashString('abc')).not.toBe(hashString('abd'));
    expect(hashString('abc')).toHaveLength(32);
  });
});
