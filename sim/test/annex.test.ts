import { describe, expect, it } from 'vitest';
import { annexCost, applyActions, cloneData, defaultContent, liveNations, tick } from '../src';
import type { GameState, Nation } from '../src';
import { makeWorld, run } from './helpers';

function copy(s: GameState): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map };
}

const nationOf = (s: GameState, id: string): Nation => s.nations.find((n) => n.id === id) as Nation;

function setup() {
  const state = copy(makeWorld(42, 6));
  const rel = state.relations.find((r) => r.border > 0)!;
  const a = nationOf(state, rel.a);
  const b = nationOf(state, rel.b);
  a.resources.politicalCapital = 60;
  b.resources.politicalCapital = 60;
  return { state, a, b };
}

function allNumbersFinite(value: unknown, path = ''): string | null {
  if (typeof value === 'number') return Number.isFinite(value) ? null : path;
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const bad = allNumbersFinite(v, `${path}.${k}`);
      if (bad) return bad;
    }
  }
  return null;
}

describe('annexation', () => {
  it('absorbs a puppet: provinces, people and half the treasury pass over', () => {
    const { state, a, b } = setup();
    b.overlord = a.id;
    b.resources.treasury = 1000;
    const provinces = a.provinces.length + b.provinces.length;
    const population = a.population + b.population;
    const cost = annexCost(a, b, defaultContent);
    const pc = a.resources.politicalCapital;
    const treasury = a.resources.treasury;
    const r = applyActions(state, [{ type: 'annexPuppet', nationId: a.id, target: b.id }]);
    expect(r.outcomes[0]!.ok).toBe(true);
    const s = r.state;
    const na = nationOf(s, a.id);
    const nb = nationOf(s, b.id);
    expect(nb.defunct).not.toBeNull();
    expect(nb.provinces).toEqual([]);
    expect(na.provinces.length).toBe(provinces);
    expect(na.population).toBeCloseTo(population, 5);
    expect(na.resources.politicalCapital).toBeCloseTo(pc - cost, 5);
    expect(na.resources.treasury).toBeCloseTo(treasury + 500, 5);
    expect(s.relations.some((x) => x.a === b.id || x.b === b.id)).toBe(false);
    expect(liveNations(s).length).toBe(state.nations.length - 1);
    expect(na.integrating.length).toBe(1);
    // The annexed provinces start with rebels.
    expect(nb.provinces.length).toBe(0);
    expect(s.provinceState[b.capital]!.rebels).toBeGreaterThan(0);
  });

  it('only works on your own puppet and with enough political capital', () => {
    const { state, a, b } = setup();
    expect(
      applyActions(state, [{ type: 'annexPuppet', nationId: a.id, target: b.id }]).outcomes[0]!.ok,
    ).toBe(false);
    b.overlord = a.id;
    a.resources.politicalCapital = 0;
    expect(
      applyActions(state, [{ type: 'annexPuppet', nationId: a.id, target: b.id }]).outcomes[0]!.ok,
    ).toBe(false);
  });

  it('the world keeps ticking without the annexed nation', () => {
    const { state, a, b } = setup();
    b.overlord = a.id;
    const s0 = tick(state, {
      actions: [{ type: 'annexPuppet', nationId: a.id, target: b.id }],
    }).state;
    expect(s0.news.log.some((e) => e.kind === 'annexation')).toBe(true);
    const s = run(s0, 365 * 3);
    expect(allNumbersFinite(s.nations.map((n) => ({ ...n, recentDecisions: [] })))).toBeNull();
    expect(nationOf(s, b.id).provinces).toEqual([]);
    const owned = new Set(s.nations.flatMap((n) => n.provinces));
    expect(owned.size).toBe(s.map.provinces.length);
  });

  it('a human nation that is annexed is game over', () => {
    const { state, a, b } = setup();
    b.overlord = a.id;
    b.aiControlled = false;
    const s = applyActions(state, [{ type: 'annexPuppet', nationId: a.id, target: b.id }]).state;
    expect(s.gameOvers.some((g) => g.nationId === b.id && g.cause === 'conquered')).toBe(true);
  });

  it('peace terms: annexing needs a big win and the capital', () => {
    const { state, a, b } = setup();
    const declared = tick(state, {
      actions: [{ type: 'declareWar', nationId: a.id, target: b.id }],
    }).state;
    const s = copy(declared);
    const def = nationOf(s, b.id);
    const att = nationOf(s, a.id);
    att.resources.politicalCapital = 60;
    def.resources.warSupport = 0.05;
    const war = s.wars[0]!;
    // Occupied land but not the capital: refused, and the capital refund keeps the political capital.
    for (const p of def.provinces) {
      if (p !== def.capital) s.provinceState[p]!.occupier = a.id;
    }
    const before = att.resources.politicalCapital;
    const refused = applyActions(s, [
      { type: 'proposePeace', nationId: a.id, warId: war.id, terms: 'annex' },
    ]);
    expect(refused.outcomes[0]!.ok).toBe(false);
    expect(nationOf(refused.state, a.id).resources.politicalCapital).toBeCloseTo(before, 5);
    // With the capital taken too it goes through.
    s.provinceState[def.capital]!.occupier = a.id;
    const done = applyActions(s, [
      { type: 'proposePeace', nationId: a.id, warId: war.id, terms: 'annex' },
    ]);
    expect(done.outcomes[0]!.ok).toBe(true);
    expect(nationOf(done.state, b.id).defunct).not.toBeNull();
    expect(done.state.wars.length).toBe(0);
  });

  it('other terms leave the loser alive', () => {
    const { state, a, b } = setup();
    const s = copy(
      tick(state, { actions: [{ type: 'declareWar', nationId: a.id, target: b.id }] }).state,
    );
    const def = nationOf(s, b.id);
    nationOf(s, a.id).resources.politicalCapital = 60;
    def.resources.warSupport = 0.05;
    for (const p of def.provinces) s.provinceState[p]!.occupier = a.id;
    const r = applyActions(s, [
      { type: 'proposePeace', nationId: a.id, warId: s.wars[0]!.id, terms: 'provinces' },
    ]);
    expect(r.outcomes[0]!.ok).toBe(true);
    const nb = nationOf(r.state, b.id);
    expect(nb.defunct).toBeNull();
    expect(nb.provinces.length).toBeGreaterThanOrEqual(2);
    expect(nb.overlord).toBeNull();
  });
});
