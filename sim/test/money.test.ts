import { describe, expect, it } from 'vitest';
import { eventCalm, buildQuote, cloneData, defaultContent, netPerYear, tick } from '../src';
import type { GameState, Nation } from '../src';
import { makeWorld } from './helpers';

function copy(s: GameState): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map };
}
function go(s: GameState, n: number): GameState {
  let x = s;
  for (let i = 0; i < n; i++) x = tick(x).state;
  return x;
}
const first = (s: GameState): Nation => s.nations[0] as Nation;

describe('money', () => {
  it('a budget under 100% saves and over 100% runs a deficit', () => {
    const save = copy(makeWorld(7, 6));
    const spend = copy(makeWorld(7, 6));
    const a = first(save);
    const b = first(spend);
    a.policy.budget = { military: 0.05, welfare: 0.05, infrastructure: 0.05, research: 0.05 };
    b.policy.budget = { military: 0.5, welfare: 0.4, infrastructure: 0.3, research: 0.3 };
    a.intel.share = 0;
    b.intel.share = 0;
    const saved = go(save, 360);
    const spent = go(spend, 360);
    expect(first(saved).resources.treasury).toBeGreaterThan(first(spent).resources.treasury);
    expect(netPerYear(first(saved).cash)).toBeGreaterThan(netPerYear(first(spent).cash));
  });

  it('never lets the treasury go below zero; cuts or bonds cover the budget', () => {
    const s = copy(makeWorld(9, 6));
    const n = first(s);
    n.resources.treasury = 0;
    n.policy.budget = { military: 0.5, welfare: 0.4, infrastructure: 0.3, research: 0.3 };
    const e = go(s, 90);
    expect(first(e).resources.treasury).toBeGreaterThan(-1e-6);
    expect(first(e).cash.cut > 0 || first(e).cash.autoBond !== null).toBe(true);
  });

  it('rejects budget lines that are negative or add up past the limit', () => {
    const s = copy(makeWorld(3, 6));
    const n = first(s);
    n.resources.politicalCapital = 100;
    const before = JSON.stringify(n.policy.budget);
    for (const budget of [
      { military: -0.1, welfare: 0.1, infrastructure: 0.1, research: 0.1 },
      { military: 1, welfare: 1, infrastructure: 1, research: 1 },
    ]) {
      const r = tick(s, { actions: [{ type: 'setBudget', nationId: n.id, budget }] });
      expect(r.events.some((e) => e.type === 'actionRejected')).toBe(true);
    }
    expect(JSON.stringify(first(s).policy.budget)).toBe(before);
  });

  it('quotes cost, upkeep and payback for a building before it is built', () => {
    const s = copy(makeWorld(5, 6));
    const g = go(s, 30);
    const n = first(g);
    const q = buildQuote(g, n, n.provinces[0] as number, 'factory', defaultContent);
    expect(q).not.toBeNull();
    if (q) {
      expect(q.cost).toBeGreaterThan(0);
      expect(q.upkeep).toBeGreaterThan(0);
      expect(q.days).toBeGreaterThan(0);
      expect(q.net).toBeCloseTo(q.gain - q.upkeep, 6);
    }
  });
});

describe('event backlog', () => {
  it('keeps the normal rate up to three waiting events, then slows down', () => {
    expect(eventCalm(0, defaultContent)).toBe(1);
    expect(eventCalm(3, defaultContent)).toBe(1);
    expect(eventCalm(10, defaultContent)).toBeLessThan(0.2);
    expect(eventCalm(20, defaultContent)).toBeLessThan(eventCalm(10, defaultContent));
    expect(eventCalm(20, defaultContent)).toBeGreaterThan(0);
  });
});
