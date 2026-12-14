import { describe, expect, it } from 'vitest';
import {
  cannotRun,
  defaultContent,
  knowledgeOf,
  networkIn,
  successChance,
  armyStrength,
  believedView,
  operationDef,
  tick,
  cloneData,
} from '../src';
import type { GameState } from '../src';
import { visibleUnrest } from '../src/systems/cultures';
import { makeWorld, rejections } from './helpers';

function setup(seed = 3): { state: GameState; a: string; b: string } {
  const state = makeWorld(seed);
  const rel = state.relations[0]!;
  for (const n of state.nations) {
    n.resources.politicalCapital = 50;
    n.resources.treasury = 1000;
  }
  return { state, a: rel.a, b: rel.b };
}
const get = (s: GameState, id: string) => s.nations.find((n) => n.id === id)!;
/** A copy of the state moved forward to another tick, so a different random draw is used. */
function at(s: GameState, offset: number): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map, tick: s.tick + offset };
}
const run = (s: GameState, n: number): GameState => {
  let cur = s;
  for (let i = 0; i < n; i++) cur = tick(cur, { actions: [] }).state;
  return cur;
};

describe('agency and networks', () => {
  it('every nation has an intelligence chief', () => {
    const { state } = setup();
    for (const n of state.nations) {
      expect(n.cabinet.some((m) => m.ministry === 'intelligence')).toBe(true);
    }
  });

  it('funding grows a network, focus concentrates it, and it decays without funding', () => {
    const { state, a, b } = setup();
    get(state, a).intel.focus = b;
    get(state, a).aiControlled = false;
    const funded = run(state, 365);
    const na = get(funded, a);
    const other = funded.nations.find((n) => n.id !== a && n.id !== b)!;
    expect(networkIn(na, b)).toBeGreaterThan(networkIn(na, other.id));
    expect(networkIn(na, b)).toBeGreaterThan(0.1);

    na.intel.share = 0;
    const faded = run(funded, 365 * 3);
    expect(networkIn(get(faded, a), b)).toBeLessThan(networkIn(na, b) * 0.6);
  });

  it('knowledge floors: self is 1, neighbours see a little, strangers nothing', () => {
    const { state, a, b } = setup();
    const na = get(state, a);
    expect(knowledgeOf(state, na, na, defaultContent)).toBe(1);
    expect(knowledgeOf(state, na, get(state, b), defaultContent)).toBeCloseTo(
      defaultContent.balance.intel.neighbourKnowledge,
    );
    na.intel.network[b] = 1;
    expect(knowledgeOf(state, na, get(state, b), defaultContent)).toBeGreaterThan(0.6);
  });

  it('secret police hide more unrest in an authoritarian state than in a democracy', () => {
    const { state, a } = setup();
    const na = get(state, a);
    na.lastTick.unrest = 0.6;
    na.government = 'authoritarian';
    na.intel.share = 0.01;
    const low = visibleUnrest(na, defaultContent);
    na.intel.share = 0.1;
    expect(visibleUnrest(na, defaultContent)).toBeLessThan(low);
    na.government = 'democracy';
    const dem = visibleUnrest(na, defaultContent);
    na.intel.share = 0.01;
    expect(visibleUnrest(na, defaultContent)).toBeCloseTo(dem);
  });
});

describe('operations', () => {
  it('validates network, cooldown, cost and target', () => {
    const { state, a, b } = setup();
    const na = get(state, a);
    expect(cannotRun(state, na, 'sabotage', b, defaultContent)).toMatch(/network/);
    expect(cannotRun(state, na, 'gatherIntel', a, defaultContent)).toMatch(/own/);
    expect(cannotRun(state, na, 'gatherIntel', 'zzz', defaultContent)).toMatch(/unknown/);
    na.resources.politicalCapital = 0;
    expect(cannotRun(state, na, 'gatherIntel', b, defaultContent)).toMatch(/political capital/);
  });

  it('gathering intel pays the costs, freshens knowledge and starts a cooldown', () => {
    const { state, a, b } = setup();
    const na = get(state, a);
    na.intel.network[b] = 1;
    na.cabinet.find((m) => m.ministry === 'intelligence')!.skill = 1;
    get(state, b).intel.share = 0;
    const pc = na.resources.politicalCapital;
    let out: GameState | null = null;
    for (let i = 0; i < 20 && !out; i++) {
      const s = tick(at(state, i * 5), {
        actions: [{ type: 'runOperation', nationId: a, op: 'gatherIntel', target: b }],
      });
      expect(rejections(s.events)).toEqual([]);
      if ((get(s.state, a).intel.fresh[b] ?? 0) > 0.9) out = s.state;
    }
    expect(out).not.toBeNull();
    const after = get(out!, a);
    expect(after.resources.politicalCapital).toBeLessThan(pc);
    expect(after.intel.log.length).toBe(1);
    const again = tick(out!, {
      actions: [{ type: 'runOperation', nationId: a, op: 'gatherIntel', target: b }],
    });
    expect(rejections(again.events).length).toBe(1);
  });

  it('success chance rises with network and falls with the target counter-intelligence', () => {
    const { state, a, b } = setup();
    const na = get(state, a);
    const nb = get(state, b);
    const def = operationDef(defaultContent, 'stealTech');
    const base = successChance(na, nb, def, defaultContent);
    na.intel.network[b] = 0.8;
    const withNet = successChance(na, nb, def, defaultContent);
    nb.intel.counter = 0.8;
    const countered = successChance(na, nb, def, defaultContent);
    expect(withNet).toBeGreaterThan(base);
    expect(countered).toBeLessThan(withNet);
  });

  it('an exposed hostile operation raises tension and records an incident', () => {
    const { state, a, b } = setup();
    const na = get(state, a);
    na.intel.network[b] = 1;
    let found = false;
    for (let i = 0; i < 60 && !found; i++) {
      const s = at(state, i * 7);
      const rel = s.relations.find((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a))!;
      const before = rel.tension;
      const out = tick(s, {
        actions: [{ type: 'runOperation', nationId: a, op: 'fundRebels', target: b }],
      }).state;
      const incidents = get(out, b).intel.incidents;
      if (incidents.length > 0) {
        found = true;
        expect(incidents[0]!.other).toBe(a);
        const r2 = out.relations.find((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a))!;
        expect(r2.tension).toBeGreaterThan(before);
      }
    }
    expect(found).toBe(true);
  });

  it('counter-intelligence needs no target and lifts the counter level', () => {
    const { state, a } = setup();
    const out = tick(state, {
      actions: [{ type: 'runOperation', nationId: a, op: 'counterIntel' }],
    });
    expect(rejections(out.events)).toEqual([]);
    expect(get(out.state, a).intel.counter).toBeGreaterThan(0.2);
  });

  it('setIntel validates and charges only when the share changes', () => {
    const { state, a, b } = setup();
    const bad = tick(state, {
      actions: [{ type: 'setIntel', nationId: a, share: 0.5, focus: null }],
    });
    expect(rejections(bad.events).length).toBe(1);
    const pc = get(state, a).resources.politicalCapital;
    const ok = tick(state, { actions: [{ type: 'setIntel', nationId: a, share: 0.05, focus: b }] });
    expect(rejections(ok.events)).toEqual([]);
    expect(get(ok.state, a).intel.share).toBe(0.05);
    expect(get(ok.state, a).resources.politicalCapital).toBeLessThan(pc);
  });
});

describe('beliefs', () => {
  it('own nation and well-known nations are seen exactly, strangers through the error', () => {
    const { state, a, b } = setup();
    const na = get(state, a);
    const nb = get(state, b);
    na.intel.error[b] = { army: 1, tech: 1, stability: 1 };
    const blurred = believedView(state, na, nb, defaultContent);
    expect(blurred.army).toBeGreaterThan(armyStrength(nb, defaultContent));
    expect(believedView(state, na, na, defaultContent).army).toBe(armyStrength(na, defaultContent));
    na.intel.network[b] = 1;
    na.intel.fresh[b] = 1;
    const sharp = believedView(state, na, nb, defaultContent);
    expect(sharp.army).toBeCloseTo(armyStrength(nb, defaultContent));
    expect(sharp.techLevel).toBeCloseTo(nb.techLevel);
  });

  it('the standing error stays in range and moves over time', () => {
    const { state, a, b } = setup();
    const later = run(state, 365);
    const e = get(later, a).intel.error[b]!;
    expect(Math.abs(e.army)).toBeLessThanOrEqual(1);
    expect(e.army).not.toBe(0);
  });

  it('a successful gather operation shrinks the error', () => {
    const { state, a, b } = setup();
    const na = get(state, a);
    na.intel.network[b] = 1;
    na.cabinet.find((m) => m.ministry === 'intelligence')!.skill = 1;
    na.intel.error[b] = { army: 0.8, tech: 0.8, stability: 0.8 };
    let sharpened = false;
    for (let i = 0; i < 20 && !sharpened; i++) {
      const s = tick(at(state, i * 5), {
        actions: [{ type: 'runOperation', nationId: a, op: 'gatherIntel', target: b }],
      });
      if (Math.abs(get(s.state, a).intel.error[b]!.army) < 0.5) sharpened = true;
    }
    expect(sharpened).toBe(true);
  });
});
