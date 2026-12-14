import { describe, expect, it } from 'vitest';
import { applyActions, cloneData, defaultContent, takeControl } from '../src';
import type { GameState } from '../src';
import { startWar } from '../src/systems/war';
import {
  assignCommanders,
  commanderEffect,
  generalCoupChance,
  generalRisk,
  takeCoupGeneral,
  updateGenerals,
} from '../src/systems/generals';
import { coupChancePerYear } from '../src/systems/leaders';
import { Rng } from '../src';
import { makeWorld } from './helpers';

const content = defaultContent;
const get = (s: GameState, id: string) => s.nations.find((n) => n.id === id)!;

function atWar(): GameState {
  const state = cloneData(takeControl(makeWorld(5), 'n001'));
  const a = get(state, 'n001');
  const b = state.nations.find((n) => n.id !== 'n001')!;
  startWar(state, a, b, content);
  return state;
}

describe('generals', () => {
  it('every nation starts with an officer corps of generated generals', () => {
    const state = makeWorld(5);
    for (const n of state.nations) {
      expect(n.generals).toHaveLength(content.balance.generals.count);
      for (const g of n.generals) {
        expect(g.name.length).toBeGreaterThan(2);
        expect(g.skill).toBeGreaterThanOrEqual(0);
        expect(g.skill).toBeLessThanOrEqual(1);
      }
    }
  });

  it('wars give each side a commander, the best available', () => {
    const state = atWar();
    assignCommanders(state, content);
    const war = state.wars[0]!;
    expect(war.commanders.attacker).not.toBeNull();
    expect(war.commanders.defender).not.toBeNull();
  });

  it('skill and trait change a side’s strength', () => {
    const state = makeWorld(5);
    const n = get(state, 'n001');
    const g = n.generals[0]!;
    g.skill = 1;
    g.trait = 'aggressive';
    const e = commanderEffect(n, g.id, content);
    expect(e.attack).toBeGreaterThan(1.1);
    expect(e.defence).toBeLessThan(e.attack);
    g.skill = 0;
    g.trait = 'logistician';
    const w = commanderEffect(n, g.id, content);
    expect(w.attack).toBeLessThan(1);
    expect(w.supply).toBeGreaterThan(1);
    expect(commanderEffect(n, null, content)).toEqual({ attack: 1, defence: 1, supply: 1 });
  });

  it('a popular, ambitious, disloyal general raises the coup chance and can take power', () => {
    const state = makeWorld(5);
    const n = get(state, 'n001');
    const before = coupChancePerYear(state, n, content);
    const g = n.generals[0]!;
    g.popularity = 0.9;
    g.ambition = 0.9;
    g.loyalty = 0.1;
    expect(generalRisk(g, false, content)).toBeGreaterThan(0.07);
    expect(generalCoupChance(state, n, content)).toBeGreaterThan(0);
    expect(coupChancePerYear(state, n, content)).toBeGreaterThan(before);
    const taken = takeCoupGeneral(state, n, content);
    expect(taken?.id).toBe(g.id);
    expect(n.generals.some((x) => x.id === g.id)).toBe(false);
  });

  it('the corps retires and replenishes so it never runs dry', () => {
    const state = makeWorld(5);
    const n = get(state, 'n001');
    n.generals = [];
    updateGenerals(state, n, content);
    expect(n.generals.length).toBe(1);
    for (let i = 0; i < 20000 && n.generals.length < content.balance.generals.count; i++) {
      state.tick += 1;
      updateGenerals(state, n, content);
    }
    expect(n.generals.length).toBe(content.balance.generals.count);
    void Rng;
  });

  it('appointing and firing generals follows the rules', () => {
    const state = atWar();
    assignCommanders(state, content);
    const war = state.wars[0]!;
    const other = get(state, 'n001').generals.find((g) => g.id !== war.commanders.attacker)!;
    const r = applyActions(
      state,
      [{ type: 'appointGeneral', nationId: 'n001', warId: war.id, generalId: other.id }],
      content,
    );
    expect(r.outcomes[0]?.ok).toBe(true);
    expect(r.state.wars[0]!.commanders.attacker).toBe(other.id);
    const s2 = r.state;
    get(s2, 'n001').resources.politicalCapital = 10;
    const approval = get(s2, 'n001').factions.find((f) => f.id === 'military')!.approval;
    const f = applyActions(
      s2,
      [{ type: 'fireGeneral', nationId: 'n001', generalId: other.id }],
      content,
    );
    const n = get(f.state, 'n001');
    expect(f.outcomes[0]?.ok).toBe(true);
    expect(n.generals.some((g) => g.id === other.id)).toBe(false);
    expect(n.resources.politicalCapital).toBeCloseTo(10 - content.balance.generals.fireCost, 5);
    expect(n.factions.find((x) => x.id === 'military')!.approval).toBeLessThan(approval);
    const bad = applyActions(
      f.state,
      [{ type: 'fireGeneral', nationId: 'n001', generalId: 999 }],
      content,
    );
    expect(bad.outcomes[0]?.ok).toBe(false);
  });
});
