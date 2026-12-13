import { describe, expect, it } from 'vitest';
import { parseCli } from '../src/args';

describe('parseCli', () => {
  it('applies defaults', () => {
    expect(parseCli([])).toMatchObject({
      seed: 1,
      nations: 6,
      years: 50,
      tick: 'day',
      logEvery: 1,
    });
    expect(parseCli([])?.provinces).toBeUndefined();
  });

  it('parses options and ignores the -- separator', () => {
    const o = parseCli([
      '--',
      '--seed',
      '42',
      '--nations',
      '8',
      '--provinces',
      '100',
      '--years',
      '50',
      '--tick',
      'week',
    ]);
    expect(o).toMatchObject({
      seed: 42,
      nations: 8,
      provinces: 100,
      years: 50,
      tick: 'week',
      out: 'runs/seed-42',
    });
  });

  it('returns null for --help', () => {
    expect(parseCli(['--help'])).toBeNull();
  });

  it('rejects bad values', () => {
    expect(() => parseCli(['--nations', '1'])).toThrow();
    expect(() => parseCli(['--years', 'abc'])).toThrow();
    expect(() => parseCli(['--tick', 'month'])).toThrow();
    expect(() => parseCli(['--bogus'])).toThrow();
  });
});
