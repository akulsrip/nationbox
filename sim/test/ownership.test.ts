import { describe, expect, it } from 'vitest';
import { applyActions, cloneData, defaultContent, tick } from '../src';
import type { GameState, Nation } from '../src';
import { makeWorld } from './helpers';

function copy(s: GameState): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map };
}
const run = (s: GameState, a: Parameters<typeof applyActions>[1][number]) =>
  applyActions(s, [a], defaultContent);

function setup() {
  const state = copy(makeWorld(42, 6));
  const a = state.nations[0] as Nation;
  a.government = 'democracy';
  for (const k of ['agriculture', 'extraction', 'industry'] as const) {
    a.ownership[k] = { level: 'private', since: -1 };
  }
  a.resources.politicalCapital = 50;
  a.resources.treasury = 1e6;
  a.lastTick.revenue = 100;
  return { state, a };
}

describe('ownership', () => {
  it('nationalising costs money and capital and angers business', () => {
    const { state, a } = setup();
    const biz = a.factions.find((f) => f.id === 'business')!.approval;
    const r = run(state, {
      type: 'setOwnership',
      nationId: a.id,
      sector: 'industry',
      level: 'mixed',
    });
    expect(r.outcomes[0]!.ok).toBe(true);
    const n = r.state.nations[0] as Nation;
    expect(n.ownership.industry.level).toBe('mixed');
    expect(n.resources.treasury).toBeLessThan(1e6);
    expect(n.resources.politicalCapital).toBeLessThan(50);
    expect(n.factions.find((f) => f.id === 'business')!.approval).toBeLessThan(biz);
  });

  it('only one step at a time and a cooldown applies', () => {
    const { state, a } = setup();
    expect(
      run(state, { type: 'setOwnership', nationId: a.id, sector: 'industry', level: 'state' })
        .outcomes[0]!.ok,
    ).toBe(false);
    const once = run(state, {
      type: 'setOwnership',
      nationId: a.id,
      sector: 'industry',
      level: 'mixed',
    }).state;
    expect(
      run(once, { type: 'setOwnership', nationId: a.id, sector: 'industry', level: 'state' })
        .outcomes[0]!.ok,
    ).toBe(false);
  });

  it('privatising pays cash and angers workers', () => {
    const { state, a } = setup();
    a.ownership.industry = { level: 'mixed', since: -1 };
    a.resources.treasury = 0;
    const w = a.factions.find((f) => f.id === 'workers')!.approval;
    const n = run(state, {
      type: 'setOwnership',
      nationId: a.id,
      sector: 'industry',
      level: 'private',
    }).state.nations[0] as Nation;
    expect(n.resources.treasury).toBeGreaterThan(0);
    expect(n.factions.find((f) => f.id === 'workers')!.approval).toBeLessThan(w);
  });

  it('state ownership raises revenue per output but lowers output', () => {
    const { state, a } = setup();
    for (const k of ['agriculture', 'extraction', 'industry'] as const) {
      a.ownership[k] = { level: 'state', since: -1 };
    }
    const t = tick(state).state.nations[0] as Nation;
    const { state: s2, a: b } = setup();
    const u = tick(s2).state.nations[0] as Nation;
    void b;
    expect(t.lastTick.output).toBeLessThan(u.lastTick.output);
    expect(t.lastTick.revenue / t.lastTick.output).toBeGreaterThan(
      u.lastTick.revenue / u.lastTick.output,
    );
  });
});

describe('AI offers to the player', () => {
  it('an AI pact proposal to a player nation waits as an offer and is enacted on accept', () => {
    const state = copy(makeWorld(42, 6));
    const rel = state.relations[0]!;
    rel.tension = 0.1;
    rel.trust = 1;
    rel.opinion = 1;
    const a = state.nations.find((n) => n.id === rel.a)!;
    const b = state.nations.find((n) => n.id === rel.b)!;
    a.resources.politicalCapital = 40;
    b.aiControlled = false;
    const r = run(state, { type: 'proposePact', nationId: a.id, target: b.id, pact: 'freeTrade' });
    expect(r.outcomes[0]!.ok).toBe(true);
    const nb = r.state.nations.find((n) => n.id === b.id)!;
    expect(nb.diplomacy.pactOffers).toHaveLength(1);
    expect(r.state.relations[0]!.pacts).not.toContain('freeTrade');
    const uid = nb.diplomacy.pactOffers[0]!.uid;
    const acc = run(r.state, { type: 'answerOffer', nationId: b.id, uid, accept: true });
    expect(acc.outcomes[0]!.ok).toBe(true);
    expect(acc.state.relations[0]!.pacts).toContain('freeTrade');
    const dec = run(r.state, { type: 'answerOffer', nationId: b.id, uid, accept: false });
    expect(dec.state.relations[0]!.pacts).not.toContain('freeTrade');
    expect(dec.state.nations.find((n) => n.id === b.id)!.diplomacy.pactOffers).toHaveLength(0);
  });
});
