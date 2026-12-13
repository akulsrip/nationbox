import { describe, expect, it } from 'vitest';
import { MINISTRIES, defaultContent, cloneData, loadState, saveState, tick } from '../src';
import type { GameState } from '../src';
import { makeWorld, rejections, run } from './helpers';

function copy(s: GameState): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map };
}

describe('monarchy', () => {
  it('is a third government type with its own rules', () => {
    const g = defaultContent.governments;
    expect(g.monarchy.unrestSuppression).toBeGreaterThan(g.democracy.unrestSuppression);
    expect(g.monarchy.unrestSuppression).toBeLessThan(g.authoritarian.unrestSuppression);
  });

  it('some generated nations are monarchies, with the monarchy title preset', () => {
    const govs = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      for (const n of makeWorld(seed, 6).nations) {
        govs.add(n.government);
        if (n.government === 'monarchy') expect(n.titlePreset).toBe('monarchy');
      }
    }
    expect(govs.has('monarchy')).toBe(true);
    expect(govs.has('democracy')).toBe(true);
    expect(govs.has('authoritarian')).toBe(true);
  });
});

describe('cabinet', () => {
  it('each nation has one minister per ministry with traits in range', () => {
    for (const n of makeWorld(42, 6).nations) {
      expect(n.cabinet.map((m) => m.ministry)).toEqual([...MINISTRIES]);
      const names = n.cabinet.map((m) => m.name);
      expect(new Set(names).size).toBe(names.length);
      for (const m of n.cabinet) {
        for (const v of [m.skill, m.loyalty, m.ambition]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        expect(m.name).toMatch(/^\S+ \S+$/);
      }
    }
  });

  it('a better finance minister brings in more revenue', () => {
    const base = makeWorld(42, 6);
    const good = copy(base);
    const bad = copy(base);
    for (const s of [good, bad]) {
      for (const n of s.nations) for (const m of n.cabinet) m.ambition = 0; // no resignations
    }
    good.nations[0]!.cabinet[0]!.skill = 1;
    bad.nations[0]!.cabinet[0]!.skill = 0;
    const rg = tick(good).state.nations[0]!.lastTick.revenue;
    const rb = tick(bad).state.nations[0]!.lastTick.revenue;
    expect(rg).toBeGreaterThan(rb);
    expect(rg / rb).toBeCloseTo(1.08 / 0.92, 1);
  });

  it('setMinister replaces the minister, costs political capital and angers their faction', () => {
    const state = copy(makeWorld(42, 6));
    const n = state.nations[0]!;
    n.resources.politicalCapital = 50;
    const old = n.cabinet[1]!;
    const before = n.factions.find((f) => f.id === old.faction)!.approval;
    const next = tick(state, {
      actions: [{ type: 'setMinister', nationId: n.id, ministry: old.ministry }],
    }).state.nations[0]!;
    expect(next.cabinet[1]!.ministry).toBe(old.ministry);
    expect(next.cabinet[1]!.name).not.toBe(old.name);
    expect(next.resources.politicalCapital).toBeLessThan(50 - 5);
    expect(next.factions.find((f) => f.id === old.faction)!.approval).toBeLessThan(before);
  });

  it('setMinister is rejected without political capital', () => {
    const state = copy(makeWorld(42, 6));
    state.nations[0]!.resources.politicalCapital = 0;
    const res = tick(state, {
      actions: [{ type: 'setMinister', nationId: state.nations[0]!.id, ministry: 'finance' }],
    });
    expect(rejections(res.events)[0]?.reason).toMatch(/political capital/);
  });

  it('ambitious, disloyal ministers resign over time and are replaced', () => {
    const state = copy(makeWorld(42, 6));
    for (const n of state.nations) {
      for (const m of n.cabinet) {
        m.ambition = 1;
        m.loyalty = 0;
      }
    }
    const names = state.nations[0]!.cabinet.map((m) => m.name);
    let s = state;
    let resigned = 0;
    for (let i = 0; i < 3650; i++) {
      const r = tick(s);
      s = r.state;
      resigned += r.events.filter((e) => e.type === 'ministerResigned').length;
    }
    expect(resigned).toBeGreaterThan(0);
    expect(s.nations[0]!.cabinet.map((m) => m.name)).not.toEqual(names);
    expect(s.nations[0]!.cabinet).toHaveLength(MINISTRIES.length);
  });

  it('survives a save/load round trip and stays deterministic', () => {
    const a = run(makeWorld(7, 6), 90);
    expect(loadState(saveState(a))).toEqual(a);
    expect(run(makeWorld(7, 6), 90).nations[0]!.cabinet).toEqual(a.nations[0]!.cabinet);
  });
});
