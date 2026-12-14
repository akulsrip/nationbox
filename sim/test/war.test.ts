import { describe, expect, it } from 'vitest';
import {
  buildMix,
  cloneData,
  defaultContent,
  frontPairs,
  initialForces,
  stateHash,
  techMultiplier,
  tick,
  totalForces,
  warScore,
  warsOf,
} from '../src';
import type { GameState, Nation } from '../src';
import { makeWorld, rejections, run } from './helpers';

/** The first pair of nations that share a land border or strait. */
function neighbours(state: GameState): [string, string] {
  const rel = state.relations.find((r) => r.border > 0 || r.seaLinks > 0);
  if (!rel) throw new Error('no neighbours');
  return [rel.a, rel.b];
}

/** A copy of the state with plenty of political capital, so declarations are affordable. */
function funded(state: GameState): GameState {
  const s = { ...state, nations: cloneData(state.nations) };
  for (const n of s.nations) n.resources.politicalCapital = 100;
  return s;
}

function declare(state: GameState, a: string, b: string): GameState {
  const result = tick(funded(state), { actions: [{ type: 'declareWar', nationId: a, target: b }] });
  expect(rejections(result.events)).toEqual([]);
  return result.state;
}

const nationOf = (s: GameState, id: string): Nation => s.nations.find((n) => n.id === id) as Nation;

describe('forces', () => {
  it('exist, follow military industry and stay finite and non-negative', () => {
    const state = run(makeWorld(42, 6), 365);
    for (const n of state.nations) {
      expect(totalForces(n)).toBeGreaterThan(0);
      for (const v of Object.values(n.forces)) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('military techs', () => {
  it('lock the motorised division until its tech is known, then share the mix', () => {
    const none = buildMix([], defaultContent);
    expect(none.has('motorised')).toBe(false);
    expect([...none.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    const some = buildMix(['motorised_divisions'], defaultContent);
    expect(some.get('motorised')).toBeGreaterThan(0);
    expect([...some.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    const forces = initialForces(10, [], defaultContent);
    expect(forces.motorised).toBe(0);
  });

  it('attack, defence, supply and mobilisation techs raise the multipliers', () => {
    const n = nationOf(makeWorld(42, 6), 'n001');
    n.research.techs = [];
    expect(techMultiplier(n, 'attack', defaultContent)).toBe(1);
    n.research.techs = ['infantry_doctrine', 'mechanised_logistics', 'mobile_reserves'];
    expect(techMultiplier(n, 'attack', defaultContent)).toBeGreaterThan(1);
    expect(techMultiplier(n, 'supply', defaultContent)).toBeGreaterThan(1);
    expect(techMultiplier(n, 'mobilisation', defaultContent)).toBeGreaterThan(1);
  });
});

describe('declaring war', () => {
  it('starts a war, costs political capital and refuses a second war on the same pair', () => {
    const state = makeWorld(42, 6);
    const [a, b] = neighbours(state);
    const s = declare(state, a, b);
    expect(s.wars.length).toBe(1);
    expect(warsOf(s, a).length).toBe(1);
    expect(nationOf(s, a).resources.politicalCapital).toBeLessThan(100);
    const again = tick(s, { actions: [{ type: 'declareWar', nationId: a, target: b }] });
    expect(rejections(again.events)[0]?.reason).toBe('already at war');
  });

  it('needs the political capital', () => {
    const state = makeWorld(42, 6);
    const [a, b] = neighbours(state);
    const poor = { ...state, nations: cloneData(state.nations) };
    nationOf(poor, a).resources.politicalCapital = 1;
    const r = tick(poor, { actions: [{ type: 'declareWar', nationId: a, target: b }] });
    expect(rejections(r.events)[0]?.reason).toMatch(/political capital/);
  });

  it('is only possible against a neighbour', () => {
    const state = makeWorld(42, 6);
    const first = state.nations[0] as Nation;
    const far = state.nations.find(
      (n) =>
        n.id !== first.id &&
        !state.relations.some(
          (r) =>
            (r.border > 0 || r.seaLinks > 0) &&
            ((r.a === first.id && r.b === n.id) || (r.b === first.id && r.a === n.id)),
        ),
    );
    if (!far) return; // every pair touches in this world
    const r = tick(funded(state), {
      actions: [{ type: 'declareWar', nationId: first.id, target: far.id }],
    });
    expect(rejections(r.events)[0]?.reason).toBe('no land or strait border');
  });
});

describe('fighting', () => {
  it('forms fronts along the border', () => {
    const state = makeWorld(42, 6);
    const [a, b] = neighbours(state);
    const s = declare(state, a, b);
    expect(frontPairs(s, s.wars[0] as never, defaultContent).length).toBeGreaterThan(0);
  });

  it('a lopsided war takes provinces, scores one way, and ends with a truce', () => {
    const state = makeWorld(42, 6);
    const [a, b] = neighbours(state);
    const start = funded(declare(state, a, b));
    const att = nationOf(start, a);
    const def = nationOf(start, b);
    for (const k of Object.keys(att.forces) as (keyof typeof att.forces)[]) {
      att.forces[k] *= 20;
      def.forces[k] *= 0.05;
    }
    // Average, loyal generals, so the commanders do not tip a knife-edge scenario.
    for (const n of [att, def]) {
      for (const g of n.generals) {
        g.skill = 0.5;
        g.trait = 'logistician';
      }
    }
    const before = att.provinces.length;
    let s = start;
    let maxScore = -1;
    for (let t = 0; t < 365 * 6 && s.wars.length > 0; t++) {
      s = tick(s, { actions: [] }).state;
      const war = s.wars[0];
      if (war) maxScore = Math.max(maxScore, warScore(s, war, a));
    }
    expect(maxScore).toBeGreaterThan(0);
    if (s.wars.length > 0) {
      // Not quite overrun: the winner imposes terms once the loser has run out of will or army.
      s = tick(funded(s), {
        actions: [{ type: 'proposePeace', nationId: a, warId: (s.wars[0] as { id: string }).id }],
      }).state;
    }
    expect(s.wars.length).toBe(0);
    expect(nationOf(s, a).provinces.length).toBeGreaterThanOrEqual(before);
    expect(nationOf(s, b).provinces.length).toBeGreaterThanOrEqual(1);
    expect(s.provinceState.every((p) => p.occupier === null)).toBe(true);
    const rel = s.relations.find((r) => r.a === a && r.b === b);
    expect(rel!.truceUntil).toBeGreaterThan(s.tick);
    // A truce blocks a new war.
    const again = tick(funded(s), { actions: [{ type: 'declareWar', nationId: a, target: b }] });
    expect(rejections(again.events)[0]?.reason).toBe('truce in force');
    // Provinces are still owned exactly once.
    const owned = s.nations.flatMap((n) => n.provinces);
    expect(new Set(owned).size).toBe(owned.length);
  });

  it('a winner cannot impose peace on an enemy that still has the will and the army', () => {
    const state = makeWorld(42, 6);
    const [a, b] = neighbours(state);
    const s = funded(declare(state, a, b));
    const war = s.wars[0] as { id: string };
    const att = nationOf(s, a);
    const def = nationOf(s, b);
    def.resources.warSupport = 0.8;
    def.resources.manpower = def.population;
    for (const k of Object.keys(def.forces) as (keyof typeof def.forces)[]) def.forces[k] = 50;
    // Make the attacker the clear winner on paper.
    for (const p of def.provinces) {
      if (p === def.capital || warScore(s, s.wars[0] as never, a) > 0.2) continue;
      (s.provinceState[p] as { occupier: string | null }).occupier = a;
    }
    expect(warScore(s, s.wars[0] as never, a)).toBeGreaterThan(0.15);
    const r = tick(s, { actions: [{ type: 'proposePeace', nationId: a, warId: war.id }] });
    expect(rejections(r.events).length).toBe(1);
    expect(r.state.wars.length).toBe(1);
    // Once the enemy's people have given up, the same terms are accepted.
    const s2 = funded(s);
    nationOf(s2, b).resources.warSupport = 0.05;
    const r2 = tick(s2, { actions: [{ type: 'proposePeace', nationId: a, warId: war.id }] });
    expect(r2.state.wars.length).toBe(0);
    void att;
  });

  it('mobilises at war: the force target and build rate rise', () => {
    const state = makeWorld(42, 6);
    const [a, b] = neighbours(state);
    const peace = funded(state);
    const war = funded(declare(state, a, b));
    for (const s of [peace, war]) {
      const n = nationOf(s, a);
      for (const k of Object.keys(n.forces) as (keyof typeof n.forces)[]) n.forces[k] = 0;
      n.resources.manpower = 1e9;
      n.stockpile.ore = 1e9;
      n.stockpile.fuel = 1e9;
    }
    const p = tick(peace, { actions: [] }).state;
    const w = tick(war, { actions: [] }).state;
    expect(totalForces(nationOf(w, a))).toBeGreaterThan(totalForces(nationOf(p, a)) * 2);
  });

  it('war scores of the two sides are opposite', () => {
    const state = makeWorld(42, 6);
    const [a, b] = neighbours(state);
    let s = declare(state, a, b);
    for (let t = 0; t < 200 && s.wars.length > 0; t++) s = tick(s, { actions: [] }).state;
    const war = s.wars[0];
    if (!war) return;
    expect(warScore(s, war, a) + warScore(s, war, b)).toBeCloseTo(0, 9);
  });

  it('stops trade between nations at war', () => {
    const state = makeWorld(42, 6);
    const [a, b] = neighbours(state);
    let s = declare(state, a, b);
    for (let t = 0; t < 60 && s.wars.length > 0; t++) {
      s = tick(s, { actions: [] }).state;
      expect(s.relations.find((r) => r.a === a && r.b === b)?.trade).toBe(0);
    }
  });

  it('orders can be set, and an unknown objective is rejected', () => {
    const state = makeWorld(42, 6);
    const [a, b] = neighbours(state);
    const s = declare(state, a, b);
    const war = s.wars[0]!;
    const ok = tick(s, {
      actions: [
        { type: 'setFrontOrders', nationId: a, warId: war.id, stance: 'hold', objective: null },
      ],
    });
    expect(rejections(ok.events)).toEqual([]);
    expect(ok.state.wars[0]!.orders.attacker.stance).toBe('hold');
    const bad = tick(s, {
      actions: [
        { type: 'setFrontOrders', nationId: a, warId: war.id, stance: 'advance', objective: 9999 },
      ],
    });
    expect(rejections(bad.events).length).toBe(1);
  });

  it('is deterministic', () => {
    const state = makeWorld(42, 6);
    const [a, b] = neighbours(state);
    const run1 = (): string => {
      let s = declare(state, a, b);
      for (let t = 0; t < 400; t++) s = tick(s, { actions: [] }).state;
      return stateHash(s);
    };
    expect(run1()).toBe(run1());
  });
});

describe('war in an AI run', () => {
  it('keeps every province owned exactly once and every nation valid', () => {
    const s = run(makeWorld(6, 6), 365 * 20);
    for (const n of s.nations) {
      expect(n.provinces.length).toBeGreaterThan(0);
      expect(n.provinces[0]).toBe(n.capital);
    }
    const owned = s.nations.flatMap((n) => n.provinces);
    expect(new Set(owned).size).toBe(owned.length);
  });
});
