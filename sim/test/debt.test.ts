import { describe, expect, it } from 'vitest';
import { applyActions, cloneData, defaultContent, takeControl } from '../src';
import type { GameState } from '../src';
import { bailoutLender, borrowRoom, creditRating, serviceDebt } from '../src/systems/debt';
import { updateEvents } from '../src/systems/events';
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

  function crisis(): GameState {
    const state = world();
    state.wars = [];
    const n = get(state, 'n001');
    n.debt.principal = 300;
    n.resources.treasury = 0;
    for (let i = 0; i < 366; i++) serviceDebt(state, n, 1 / 365, content);
    updateEvents(state, n, content);
    return state;
  }

  it('a year of unpaid interest raises the debt-crisis event instead of defaulting', () => {
    const state = crisis();
    const n = get(state, 'n001');
    expect(n.events.pending.some((p) => p.template === 'debt_crisis')).toBe(true);
    expect(n.debt.defaults).toBe(0);
    expect(n.debt.warned).toBe(true);
  });

  it('austerity resets the clock and raises tax; the debt stays', () => {
    const state = crisis();
    const n = get(state, 'n001');
    const tax = n.policy.taxRate;
    const owed = n.debt.principal;
    n.resources.politicalCapital = 20;
    const uid = n.events.pending.find((p) => p.template === 'debt_crisis')!.uid;
    const r = applyActions(
      state,
      [{ type: 'resolveEvent', nationId: 'n001', uid, option: 'austerity' }],
      content,
    );
    const after = get(r.state, 'n001');
    expect(r.outcomes[0]?.ok).toBe(true);
    expect(after.debt.missedYears).toBe(0);
    expect(after.debt.principal).toBe(owed);
    expect(after.policy.taxRate).toBeGreaterThan(tax);
  });

  it('a bailout needs a willing lender, then moves half the debt into a loan', () => {
    const state = crisis();
    const n = get(state, 'n001');
    n.resources.politicalCapital = 20;
    for (const rel of state.relations) {
      rel.trust = 0.1;
      rel.opinion = 0.1;
    }
    expect(bailoutLender(state, n, content)).toBeNull();
    const uid = n.events.pending.find((p) => p.template === 'debt_crisis')!.uid;
    const act = [{ type: 'resolveEvent' as const, nationId: 'n001', uid, option: 'bailout' }];
    expect(applyActions(state, act, content).outcomes[0]?.ok).toBe(false);
    const rel = state.relations.find((r) => r.a === 'n001' || r.b === 'n001')!;
    rel.trust = 0.9;
    rel.opinion = 0.9;
    const friend = get(state, rel.a === 'n001' ? rel.b : rel.a);
    friend.resources.treasury = 1000;
    const owed = n.debt.principal;
    const r = applyActions(state, act, content);
    expect(r.outcomes[0]?.ok).toBe(true);
    expect(get(r.state, 'n001').debt.principal).toBeCloseTo(owed / 2);
    expect(r.state.loans.some((l) => l.borrower === 'n001' && l.lender === friend.id)).toBe(true);
  });

  it('an undecided crisis becomes a default after the auto-resolve time', () => {
    const state = crisis();
    const n = get(state, 'n001');
    n.resources.treasury = 0;
    for (let i = 0; i < 366; i++) {
      state.tick += 1;
      updateEvents(state, n, content);
    }
    expect(n.debt.defaults).toBe(1);
    expect(n.events.pending.some((p) => p.template === 'debt_crisis')).toBe(false);
  });

  it('a pending crisis lapses once the debt is repaid and never defaults', () => {
    const state = crisis();
    const n = get(state, 'n001');
    n.debt.principal = 0;
    n.debt.missedYears = 0;
    for (let i = 0; i < 400; i++) {
      state.tick += 1;
      updateEvents(state, n, content);
    }
    expect(n.debt.defaults).toBe(0);
    expect(n.events.pending.some((p) => p.template === 'debt_crisis')).toBe(false);
  });
});
