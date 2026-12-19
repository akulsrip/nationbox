import { describe, expect, it } from 'vitest';
import { stepWithAi } from '../src';
import type { GameState } from '../src';
import { makeWorld } from './helpers';

function check(state: GameState): string[] {
  const problems: string[] = [];
  const finite = (label: string, v: number): void => {
    if (!Number.isFinite(v)) problems.push(`${label} not finite: ${v}`);
  };
  for (const n of state.nations) {
    const r = n.resources;
    const where = `${n.id}@${state.tick}`;
    for (const [k, v] of Object.entries({
      population: n.population,
      treasury: r.treasury,
      civ: r.industry.civilian,
      mil: r.industry.military,
      manpower: r.manpower,
      pc: r.politicalCapital,
      stability: r.stability,
      warSupport: r.warSupport,
      tax: n.policy.taxRate,
      extraction: n.extraction,
      food: n.stockpile.food,
      ore: n.stockpile.ore,
      fuel: n.stockpile.fuel,
      timber: n.stockpile.timber,
    })) {
      finite(`${where} ${k}`, v);
      if (v < 0) problems.push(`${where} ${k} negative: ${v}`);
    }
    for (const k of ['stability', 'warSupport'] as const) {
      if (r[k] > 1) problems.push(`${where} ${k} > 1: ${r[k]}`);
    }
    const b = n.policy.budget;
    const lines = b.military + b.welfare + b.infrastructure + b.research;
    if (lines < 0 || lines > 1.5 + 1e-6) {
      problems.push(`${where} budget lines add up to ${lines}`);
    }
    const power = n.factions.reduce((a, f) => a + f.power, 0);
    if (Math.abs(power - 1) > 1e-6) problems.push(`${where} faction power sums to ${power}`);
    for (const f of n.factions) {
      if (f.approval < 0 || f.approval > 1 || !Number.isFinite(f.approval)) {
        problems.push(`${where} ${f.id} approval ${f.approval}`);
      }
    }
    if (r.politicalCapital > 60) problems.push(`${where} political capital over cap`);
  }
  for (const rel of state.relations) {
    if (!(rel.tension >= 0 && rel.tension <= 1)) problems.push(`tension ${rel.tension}`);
    if (!(rel.trade >= 0)) problems.push(`trade ${rel.trade}`);
  }
  return problems;
}

describe('sanity over a long run', () => {
  it.each([1, 2, 3])(
    'seed %i: 50 years, 8 nations, no NaN or impossible values',
    (seed) => {
      let state = makeWorld(seed, 8);
      const problems: string[] = [];
      for (let i = 0; i < 50 * 365 && problems.length === 0; i++) {
        state = stepWithAi(state).state;
        // Checking every tick is cheap enough and catches transient violations.
        problems.push(...check(state));
      }
      expect(problems.slice(0, 5)).toEqual([]);
    },
    90_000,
  );

  it('the world stays alive: stability is not pinned to 0 or 1 after 50 years', () => {
    let state = makeWorld(9, 8);
    for (let i = 0; i < 50 * 365; i++) state = stepWithAi(state).state;
    for (const n of state.nations) {
      expect(n.resources.stability).toBeGreaterThan(0.05);
      expect(n.resources.stability).toBeLessThan(0.95);
    }
  }, 120000);
});
