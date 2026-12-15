import { describe, expect, it } from 'vitest';
import { applyActions, cloneData, defaultContent, takeControl } from '../src';
import type { GameState } from '../src';
import { borrowRoom, creditRating, serviceDebt } from '../src/systems/debt';
import { makeWorld } from './helpers';

const content = defaultContent;
const get = (s: GameState, id: string) => s.nations.find((n) => n.id === id)!;

function world(): GameState {
  const state = cloneData(takeControl(makeWorld(5), 'n001'));
  get(state, 'n001').lastTick.revenue = 100;
  return state;
}

describe('government bonds', () => {
  it('a debt-free stable nation is rated A and can borrow a year of revenue', () => {
    const state = world();
    const n = get(state, 'n001');
    n.resources.stability = 0.6;
    state.wars = [];
    expect(creditRating(state, n, content)).toBe('A');
    expect(borrowRoom(state, n, content)).toBeCloseTo(100);
  });

  it('issueBonds adds cash and debt within the limit, repayBonds reverses it', () => {
    const state = world();
    state.wars = [];
    get(state, 'n001').resources.stability = 0.6;
    const before = get(state, 'n001').resources.treasury;
    let r = applyActions(state, [{ type: 'issueBonds', nationId: 'n001', amount: 50 }], content);
    expect(r.outcomes[0]?.ok).toBe(true);
    let n = get(r.state, 'n001');
    expect(n.debt.principal).toBe(50);
    expect(n.resources.treasury).toBeCloseTo(before + 50);
    r = applyActions(r.state, [{ type: 'issueBonds', nationId: 'n001', amount: 500 }], content);
    expect(r.outcomes[0]?.ok).toBe(false);
    r = applyActions(r.state, [{ type: 'repayBonds', nationId: 'n001', amount: 20 }], content);
    n = get(r.state, 'n001');
    expect(n.debt.principal).toBe(30);
  });

  it('heavy debt lowers the rating to D and closes borrowing', () => {
    const state = world();
    state.wars = [];
    const n = get(state, 'n001');
    n.debt.principal = 300;
    expect(creditRating(state, n, content)).toBe('D');
    expect(borrowRoom(state, n, content)).toBe(0);
  });

  it('unpaid interest piles up and ends in a default that cuts debt and closes the market', () => {
    const state = world();
    const n = get(state, 'n001');
    n.debt.principal = 300;
    n.resources.treasury = 0;
    const stab = n.resources.stability;
    for (let i = 0; i < 365 * 2 + 5; i++) serviceDebt(state, n, 1 / 365, content);
    expect(n.debt.defaults).toBe(1);
    expect(n.debt.closedUntil).toBeGreaterThan(state.tick);
    expect(n.resources.stability).toBeLessThan(stab);
    expect(state.news.log.some((e) => e.kind === 'debtDefault')).toBe(true);
    expect(creditRating(state, n, content)).toBe('D');
  });
});
