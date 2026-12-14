import { describe, expect, it } from 'vitest';
import {
  applyActions,
  cloneData,
  defaultContent,
  isSanctioned,
  tick,
  ultimatumAccepted,
} from '../src';
import type { GameState } from '../src';
import { makeWorld } from './helpers';

function copy(s: GameState): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map };
}
const p = defaultContent.balance.pacts;

function setup() {
  const state = copy(makeWorld(42, 6));
  const rel = state.relations[0]!;
  rel.tension = 0.1;
  rel.trust = 1;
  rel.opinion = 1;
  const a = state.nations.find((n) => n.id === rel.a)!;
  const b = state.nations.find((n) => n.id === rel.b)!;
  a.resources.politicalCapital = 40;
  b.resources.politicalCapital = 40;
  return { state, rel, a, b };
}

const ok = (state: GameState, action: Parameters<typeof applyActions>[1][number]) =>
  applyActions(state, [action], defaultContent).outcomes[0]!;

describe('pacts', () => {
  it('free trade needs good relations and removes tariffs', () => {
    const { state, rel, a, b } = setup();
    expect(
      ok(state, { type: 'proposePact', nationId: a.id, target: b.id, pact: 'freeTrade' }).ok,
    ).toBe(true);
    const low = copy(state);
    low.relations[0]!.opinion = 0.2;
    expect(
      ok(low, { type: 'proposePact', nationId: a.id, target: b.id, pact: 'freeTrade' }).ok,
    ).toBe(false);
    const signed = applyActions(
      state,
      [{ type: 'proposePact', nationId: a.id, target: b.id, pact: 'freeTrade' }],
      defaultContent,
    ).state;
    expect(signed.relations[0]!.pacts).toContain('freeTrade');
    expect(signed.relations[0]!.deal).toBe(true);
    void rel;
  });

  it('a sanction blocks trade between the pair', () => {
    const { state, rel, a, b } = setup();
    a.stockpile.food = 1e6;
    b.stockpile.food = 0;
    b.resources.treasury = 1e6;
    const s = applyActions(
      state,
      [{ type: 'setSanction', nationId: a.id, target: b.id, on: true }],
      defaultContent,
    ).state;
    expect(isSanctioned(s, rel.a, rel.b)).toBe(true);
    expect(tick(s).state.relations[0]!.trade).toBe(0);
  });

  it('a supply contract moves goods at the fixed price and breaks when unfulfilled', () => {
    const { state, a, b } = setup();
    a.lastTick.resources.production.ore = 100;
    a.stockpile.ore = 1000;
    b.resources.treasury = 1000;
    const r = applyActions(
      state,
      [
        {
          type: 'proposeContract',
          nationId: b.id,
          target: a.id,
          resource: 'ore',
          amount: 10,
          years: 5,
          sells: false,
        },
      ],
      defaultContent,
    );
    expect(r.outcomes[0]!.ok).toBe(true);
    expect(r.state.contracts).toHaveLength(1);
    const after = tick(r.state).state;
    expect(after.nations.find((n) => n.id === a.id)!.resources.treasury).toBeGreaterThan(
      a.resources.treasury - 1e-9,
    );
    // an embargo stops deliveries: the contract breaks after the missed-years limit
    let blocked = copy(r.state);
    blocked.relations[0]!.embargo = a.id;
    const id = blocked.contracts[0]!.id;
    for (let i = 0; i < Math.ceil(p.contractMissedLimitYears * 365) + 30; i++) {
      blocked = tick(blocked).state;
    }
    expect(blocked.contracts.some((c) => c.id === id)).toBe(false);
    expect(blocked.nations.find((n) => n.id === a.id)!.diplomacy.betrayal).toBeGreaterThan(0);
  });

  it('an ultimatum from a much stronger nation succeeds, a weak one is refused', () => {
    const { state, rel, a, b } = setup();
    rel.border = Math.max(1, rel.border);
    const strongMine = copy(state);
    const sa = strongMine.nations.find((n) => n.id === a.id)!;
    const sb = strongMine.nations.find((n) => n.id === b.id)!;
    sa.forces = { infantry: 1000, armour: 1000, artillery: 1000, motorised: 0 } as never;
    sb.forces = { infantry: 1, armour: 0, artillery: 0, motorised: 0 } as never;
    expect(ultimatumAccepted(sa, sb, 'tribute', defaultContent)).toBe(true);
    const weak = copy(state);
    const wa = weak.nations.find((n) => n.id === a.id)!;
    const wb = weak.nations.find((n) => n.id === b.id)!;
    wa.forces = { infantry: 1, armour: 0, artillery: 0, motorised: 0 } as never;
    wb.forces = { infantry: 1000, armour: 1000, artillery: 1000, motorised: 0 } as never;
    expect(ultimatumAccepted(wa, wb, 'tribute', defaultContent)).toBe(false);
  });

  it('a puppet pays tribute and cannot attack its overlord', () => {
    const { state, a, b } = setup();
    b.overlord = a.id;
    b.lastTick.revenue = 100;
    b.resources.treasury = 1000;
    const before = a.resources.treasury;
    const next = tick(state).state;
    expect(next.nations.find((n) => n.id === a.id)!.resources.treasury).toBeGreaterThan(before);
    const r = applyActions(
      state,
      [{ type: 'declareWar', nationId: b.id, target: a.id }],
      defaultContent,
    );
    expect(r.outcomes[0]!.ok).toBe(false);
  });

  it('release makes a puppet independent', () => {
    const { state, a, b } = setup();
    b.overlord = a.id;
    const s = applyActions(
      state,
      [{ type: 'releasePuppet', nationId: a.id, target: b.id }],
      defaultContent,
    ).state;
    expect(s.nations.find((n) => n.id === b.id)!.overlord).toBeNull();
  });
});
