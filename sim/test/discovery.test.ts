import { describe, expect, it } from 'vitest';
import { cloneData, defaultContent, stateHash, stepWithAi } from '../src';
import { makeWorld, run } from './helpers';

const FINITE = ['ore', 'fuel', 'uranium', 'rareMetals'] as const;

describe('deposit discovery', () => {
  it('starts with nothing found', () => {
    for (const ps of makeWorld(42, 6).provinceState)
      for (const r of FINITE) expect(ps.found[r]).toBe(0);
  });

  it('finds deposits over time, adding to both reserves and yearly flow', () => {
    const state = run(makeWorld(42, 6), 365 * 10);
    let found = 0;
    for (const ps of state.provinceState)
      for (const r of FINITE) {
        found += ps.found[r];
        expect(ps.found[r]).toBeGreaterThanOrEqual(0);
        expect(ps.reserves[r]).toBeGreaterThanOrEqual(0);
      }
    expect(found).toBeGreaterThan(0);
  });

  it('can be switched off with a zero chance, and stays deterministic', () => {
    const off = cloneData(defaultContent);
    off.balance.resources.discovery.chancePerYear = 0;
    const a = run(makeWorld(42, 6), 365 * 3);
    expect(stateHash(a)).toBe(stateHash(run(makeWorld(42, 6), 365 * 3)));
    const none = makeWorld(42, 6);
    let s = none;
    for (let i = 0; i < 365 * 2; i++) s = stepWithAi(s, off).state;
    for (const ps of s.provinceState) for (const r of FINITE) expect(ps.found[r]).toBe(0);
  });
});
