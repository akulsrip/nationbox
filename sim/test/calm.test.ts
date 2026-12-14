import { describe, expect, it } from 'vitest';
import { cloneData, defaultContent } from '../src';
import { calmYears, startWar } from '../src/systems/war';
import { makeWorld } from './helpers';

const content = defaultContent;

describe('calmYears', () => {
  it('is zero during a war and grows with years of peace', () => {
    const state = cloneData(makeWorld(5));
    const [a, b] = state.nations;
    startWar(state, a!, b!, content);
    expect(calmYears(state, content)).toBe(0);
    state.wars = [];
    const early = calmYears(state, content);
    state.tick += 365 * 5;
    expect(calmYears(state, content)).toBeGreaterThan(early + 4.9);
  });
});
