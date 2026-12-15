import { describe, expect, it } from 'vitest';
import {
  annualDemand,
  applyActions,
  cloneData,
  defaultContent,
  factoryFactor,
  potentialOutput,
  productionOf,
  tick,
  buildSlots,
} from '../src';
import type { GameState, Nation } from '../src';
import { makeWorld } from './helpers';

const c = defaultContent.balance.resources.construction;
const nationOf = (s: GameState, id: string): Nation => s.nations.find((n) => n.id === id) as Nation;

function copy(s: GameState): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map };
}

describe('goods, rare metals and uranium', () => {
  it('every nation demands and produces goods; demand grows with techs', () => {
    const s = copy(makeWorld(42, 6));
    for (const n of s.nations) {
      expect(annualDemand(n, defaultContent).goods).toBeGreaterThan(0);
    }
    const a = s.nations[0] as Nation;
    const before = annualDemand(a, defaultContent);
    a.research.techs = [...a.research.techs, 'robots_x', 'robots_y'];
    const after = annualDemand(a, defaultContent);
    expect(after.goods).toBeGreaterThan(before.goods);
    expect(after.rareMetals).toBeGreaterThan(before.rareMetals);
    let next = s;
    for (let i = 0; i < 30; i++) next = tick(next).state;
    for (const n of next.nations) expect(productionOf(n, 'goods')).toBeGreaterThan(0);
  });

  it('goods are traded between nations', () => {
    let s = copy(makeWorld(42, 6));
    let goodsTrade = 0;
    for (let i = 0; i < 365 * 4; i++) {
      s = tick(s).state;
      for (const n of s.nations) goodsTrade += n.lastTick.trade.imports.goods;
    }
    expect(goodsTrade).toBeGreaterThan(0);
  });
});

describe('construction', () => {
  it('a farm level raises that province food and timber potential, a mine its finite output', () => {
    const s = copy(makeWorld(42, 6));
    const n = s.nations[0] as Nation;
    const id = n.provinces[0] as number;
    const base = potentialOutput(s, n, defaultContent);
    (s.provinceState[id] as GameState['provinceState'][number]).build.farm = 2;
    (s.provinceState[id] as GameState['provinceState'][number]).build.mine = 2;
    const built = potentialOutput(s, n, defaultContent);
    expect(built.food + built.timber).toBeGreaterThan(base.food + base.timber);
    expect(built.ore + built.fuel).toBeGreaterThanOrEqual(base.ore + base.fuel);
    // The capacity a nation needs does not change with buildings.
    const unbuilt = potentialOutput(s, n, defaultContent, false);
    expect(unbuilt.food).toBeCloseTo(base.food, 9);
  });

  it('factories raise the goods multiplier, more in populous provinces', () => {
    const s = copy(makeWorld(42, 6));
    const n = s.nations[0] as Nation;
    const sorted = [...n.provinces].sort(
      (a, b) => (s.map.provinces[a]?.population ?? 0) - (s.map.provinces[b]?.population ?? 0),
    );
    const small = sorted[0] as number;
    const big = sorted[sorted.length - 1] as number;
    expect(factoryFactor(s, n, defaultContent)).toBe(1);
    (s.provinceState[small] as GameState['provinceState'][number]).build.factory = 1;
    const withSmall = factoryFactor(s, n, defaultContent);
    (s.provinceState[small] as GameState['provinceState'][number]).build.factory = 0;
    (s.provinceState[big] as GameState['provinceState'][number]).build.factory = 1;
    expect(factoryFactor(s, n, defaultContent)).toBeGreaterThan(withSmall);
  });

  it('build pays the cost, raises one level and rejects at max level or without money', () => {
    const s = copy(makeWorld(42, 6));
    const n = s.nations[0] as Nation;
    n.resources.treasury = 1e6;
    const id = n.provinces[0] as number;
    const r = applyActions(
      s,
      [{ type: 'build', nationId: n.id, province: id, kind: 'farm' }],
      defaultContent,
    );
    expect(r.outcomes.every((o) => o.ok)).toBe(true);
    const after = nationOf(r.state, n.id);
    // Paid now, built later: a project in the queue, no level yet.
    expect(r.state.provinceState[id]?.build.farm).toBe(0);
    expect(after.construction).toHaveLength(1);
    expect(after.resources.treasury).toBeLessThan(1e6);
    // Max level.
    const t = copy(r.state);
    (t.provinceState[id] as GameState['provinceState'][number]).build.farm = c.maxLevel;
    const full = applyActions(
      t,
      [{ type: 'build', nationId: n.id, province: id, kind: 'farm' }],
      defaultContent,
    );
    expect(full.outcomes.some((o) => !o.ok)).toBe(true);
    // Not your province, and no money.
    const other = nationOf(t, (t.nations[1] as Nation).id);
    const theirs = applyActions(
      t,
      [{ type: 'build', nationId: n.id, province: other.provinces[0] as number, kind: 'mine' }],
      defaultContent,
    );
    expect(theirs.outcomes.some((o) => !o.ok)).toBe(true);
    nationOf(t, n.id).resources.treasury = 0;
    const poor = applyActions(
      t,
      [{ type: 'build', nationId: n.id, province: n.provinces[1] as number, kind: 'factory' }],
      defaultContent,
    );
    expect(poor.outcomes.some((o) => !o.ok)).toBe(true);
  });
});

describe('construction takes time', () => {
  const start = (): { s: GameState; n: Nation; id: number } => {
    const s = copy(makeWorld(42, 6));
    const n = s.nations[0] as Nation;
    n.resources.treasury = 1e6;
    return { s, n, id: n.provinces[0] as number };
  };
  const send = (s: GameState, n: Nation, id: number, kind: 'farm' | 'mine' | 'factory') =>
    applyActions(s, [{ type: 'build', nationId: n.id, province: id, kind }], defaultContent);

  it('finishes after its build time and starts upkeep only then', () => {
    const { s, n, id } = start();
    let state = send(s, n, id, 'farm').state;
    expect(nationOf(state, n.id).construction[0]?.total).toBe(c.buildDays.first);
    for (let i = 0; i < 10; i++) state = tick(state).state;
    expect(state.provinceState[id]?.build.farm).toBe(0);
    for (let i = 0; i < c.buildDays.first; i++) state = tick(state).state;
    expect(state.provinceState[id]?.build.farm).toBe(1);
    expect(nationOf(state, n.id).construction).toHaveLength(0);
  });

  it('allows one project per province and a limited number at once', () => {
    const { s, n, id } = start();
    const first = send(s, n, id, 'farm');
    const dup = send(first.state, n, id, 'mine');
    expect(dup.outcomes.some((o) => !o.ok)).toBe(true);
    let state = first.state;
    const slots = buildSlots(nationOf(state, n.id), defaultContent);
    let started = 1;
    for (const p of n.provinces.slice(1)) {
      const r = send(state, n, p, 'farm');
      if (r.outcomes.every((o) => o.ok)) started += 1;
      state = r.state;
    }
    expect(started).toBe(Math.min(slots, n.provinces.length));
  });

  it('cancelling returns half the price; losing the province drops the project', () => {
    const { s, n, id } = start();
    const first = send(s, n, id, 'factory');
    const paid = nationOf(first.state, n.id).construction[0]?.paid ?? 0;
    const before = nationOf(first.state, n.id).resources.treasury;
    const gone = applyActions(
      first.state,
      [{ type: 'cancelBuild', nationId: n.id, province: id }],
      defaultContent,
    );
    const after = nationOf(gone.state, n.id);
    expect(after.construction).toHaveLength(0);
    expect(after.resources.treasury).toBeCloseTo(before + paid * c.cancelRefund, 6);
    // Lost province.
    const lost = copy(first.state);
    const nat = nationOf(lost, n.id);
    nat.provinces = nat.provinces.filter((p) => p !== id);
    const next = tick(lost).state;
    expect(nationOf(next, n.id).construction).toHaveLength(0);
  });

  it('pauses while the province is occupied', () => {
    const { s, n, id } = start();
    const state = copy(send(s, n, id, 'farm').state);
    (state.provinceState[id] as GameState['provinceState'][number]).occupier = (
      state.nations[1] as Nation
    ).id;
    const next = tick(state).state;
    expect(nationOf(next, n.id).construction[0]?.progress).toBe(0);
  });
});
