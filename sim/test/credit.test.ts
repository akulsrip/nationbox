import { describe, expect, it } from 'vitest';
import { cloneData, creditOf, debtOf, defaultContent, tick, applyActions } from '../src';
import type { GameState } from '../src';
import { makeWorld } from './helpers';

function copy(s: GameState): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map };
}
const m = defaultContent.balance.market;

function setup(): { state: GameState; seller: number; buyer: number } {
  const state = copy(makeWorld(42, 6));
  const rel = state.relations[0]!;
  rel.tension = 0.1;
  rel.trust = 1;
  rel.opinion = 1;
  const seller = state.nations.findIndex((n) => n.id === rel.a);
  const buyer = state.nations.findIndex((n) => n.id === rel.b);
  state.nations[seller]!.stockpile.food = 1e6;
  state.nations[buyer]!.stockpile.food = 0;
  state.nations[buyer]!.resources.treasury = 0;
  return { state, seller, buyer };
}

describe('trade credit', () => {
  it('a broke buyer buys on credit from a trusting seller', () => {
    const { state, seller, buyer } = setup();
    state.nations[buyer]!.lastTick.revenue = 100;
    const next = tick(state).state;
    expect(next.relations[0]!.trade).toBeGreaterThan(0);
    const debt = debtOf(next, state.nations[buyer]!.id);
    expect(debt).toBeGreaterThan(0);
    expect(debt).toBeLessThanOrEqual(m.creditLimitYears * 100 * 1.001);
    const mine = next.loans.find(
      (l) => l.lender === state.nations[seller]!.id && l.borrower === state.nations[buyer]!.id,
    );
    expect(mine).toBeDefined();
    expect(creditOf(next, state.nations[seller]!.id)).toBeGreaterThanOrEqual(mine!.balance);
    expect(next.nations[buyer]!.resources.treasury).toBeGreaterThanOrEqual(0);
  });

  it('no credit without trust', () => {
    const { state, seller, buyer } = setup();
    state.nations[buyer]!.lastTick.revenue = 100;
    state.relations[0]!.trust = 0;
    const next = tick(state).state;
    const ids = [state.nations[seller]!.id, state.nations[buyer]!.id];
    expect(
      next.loans.filter((l) => ids.includes(l.lender) && ids.includes(l.borrower)),
    ).toHaveLength(0);
    expect(next.nations[buyer]!.resources.treasury).toBeGreaterThanOrEqual(0);
  });

  it('a loan accrues interest and is repaid from the treasury', () => {
    const { state, seller, buyer } = setup();
    state.loans.push({
      lender: state.nations[seller]!.id,
      borrower: state.nations[buyer]!.id,
      balance: 100,
      missedYears: 0,
    });
    state.nations[buyer]!.resources.treasury = 1000;
    state.relations[0]!.embargo = state.relations[0]!.a; // no new trade
    const before = state.nations[seller]!.resources.treasury;
    const next = tick(state).state;
    expect(next.loans[0]!.balance).toBeLessThan(100);
    expect(next.nations[seller]!.resources.treasury).toBeGreaterThan(before);
  });

  it('a borrower that cannot pay defaults and loses trust', () => {
    const { state, seller, buyer } = setup();
    state.loans.push({
      lender: state.nations[seller]!.id,
      borrower: state.nations[buyer]!.id,
      balance: 100,
      missedYears: m.defaultMissedYears,
    });
    state.relations[0]!.embargo = state.relations[0]!.a;
    const next = tick(state).state;
    const ids = [state.nations[seller]!.id, state.nations[buyer]!.id];
    expect(
      next.loans.filter((l) => ids.includes(l.lender) && ids.includes(l.borrower)),
    ).toHaveLength(0);
    expect(next.relations[0]!.trust).toBeLessThan(1);
    expect(next.nations[buyer]!.diplomacy.betrayal).toBeGreaterThan(0);
  });
});

describe('tariffs', () => {
  it('setTariff validates the range and costs political capital to raise', () => {
    const state = makeWorld(42, 6);
    const id = state.nations[0]!.id;
    state.nations[0]!.resources.politicalCapital = 10;
    const bad = applyActions(
      state,
      [{ type: 'setTariff', nationId: id, rate: 0.9 }],
      defaultContent,
    );
    expect(bad.outcomes[0]!.ok).toBe(false);
    const ok = applyActions(
      state,
      [{ type: 'setTariff', nationId: id, rate: 0.2 }],
      defaultContent,
    );
    expect(ok.state.nations[0]!.tariff).toBe(0.2);
    expect(ok.state.nations[0]!.resources.politicalCapital).toBe(10 - m.tariffCost);
  });

  it('a tariff cuts the traded volume', () => {
    const { state, buyer } = setup();
    state.nations[buyer]!.resources.treasury = 1e6;
    const plain = tick(copy(state)).state.relations[0]!.trade;
    state.nations[buyer]!.tariff = m.maxTariff;
    const taxed = tick(state).state.relations[0]!.trade;
    expect(taxed).toBeLessThan(plain);
  });
});

describe('transit trade', () => {
  it('two nations without a relation can trade through a third, which keeps a cut', () => {
    const state = copy(makeWorld(42, 6));
    const has = (a: string, b: string): boolean =>
      state.relations.some((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
    const ids = state.nations.map((n) => n.id);
    let found: [number, number, number] | null = null;
    for (let i = 0; i < ids.length && !found; i++)
      for (let j = i + 1; j < ids.length && !found; j++) {
        if (has(ids[i]!, ids[j]!)) continue;
        for (let k = 0; k < ids.length; k++)
          if (k !== i && k !== j && has(ids[i]!, ids[k]!) && has(ids[k]!, ids[j]!)) {
            found = [i, j, k];
            break;
          }
      }
    if (!found) return; // this world has no such triple
    const [i, j, k] = found;
    for (const r of state.relations) {
      r.tension = 0;
      r.deal = true;
    }
    state.nations[i]!.stockpile.food = 1e6;
    state.nations[j]!.stockpile.food = 0;
    state.nations[j]!.resources.treasury = 1e6;
    const viaBefore = state.nations[k]!.resources.treasury;
    const next = tick(state).state;
    expect(next.nations[j]!.stockpile.food).toBeGreaterThan(0);
    expect(next.nations[k]!.resources.treasury).toBeGreaterThan(viaBefore * 0.5);
  });
});
