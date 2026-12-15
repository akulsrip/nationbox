import { describe, expect, it } from 'vitest';
import { applyActions, cloneData, defaultContent, takeControl } from '../src';
import type { GameState } from '../src';
import { startWar } from '../src/systems/war';
import {
  bestDelivery,
  cannotStartProgramme,
  cannotStrike,
  deterrenceOf,
  launchStrike,
  updateNuclear,
  warheadCount,
} from '../src/systems/nuclear';
import { conditionsHold } from '../src/systems/events';
import { makeWorld } from './helpers';

const content = defaultContent;
const get = (s: GameState, id: string) => s.nations.find((n) => n.id === id)!;
const give = (n: ReturnType<typeof get>, ...techs: string[]) => {
  for (const t of techs) if (!n.research.techs.includes(t)) n.research.techs.push(t);
};

function atWar(): GameState {
  const state = cloneData(takeControl(makeWorld(5), 'n001'));
  const a = get(state, 'n001');
  const b = state.nations.find((n) => n.id !== 'n001')!;
  startWar(state, a, b, content);
  return state;
}

describe('nuclear weapons', () => {
  it('a programme needs fission and political capital, and runs once started', () => {
    const state = cloneData(takeControl(makeWorld(5), 'n001'));
    const n = get(state, 'n001');
    n.research.techs = n.research.techs.filter((t) => t !== 'nuclear_fission');
    expect(cannotStartProgramme(n)).toBe('needs nuclear fission');
    give(n, 'nuclear_fission');
    n.resources.politicalCapital = 20;
    const r = applyActions(state, [{ type: 'startNuclearProgramme', nationId: 'n001' }], content);
    expect(r.outcomes[0]?.ok).toBe(true);
    expect(get(r.state, 'n001').nuclear.programme).toBe(true);
    expect(cannotStartProgramme(get(r.state, 'n001'))).toBe('a programme is already under way');
  });

  it('progress needs money and uranium, then a first test and a growing arsenal', () => {
    const state = cloneData(makeWorld(5));
    const n = get(state, 'n001');
    give(n, 'nuclear_fission', 'atomic_weapons');
    n.nuclear.programme = true;
    n.resources.treasury = 1e6;
    n.stockpile.uranium = 0;
    updateNuclear(state, n, content);
    expect(n.nuclear.progress).toBe(0);
    n.stockpile.uranium = 1e3;
    for (let i = 0; i < 365 * 8 && warheadCount(n) < 2; i++) {
      state.tick += 1;
      n.resources.treasury = 1e6;
      updateNuclear(state, n, content);
    }
    expect(n.nuclear.tested).toBe(true);
    expect(warheadCount(n)).toBeGreaterThanOrEqual(2);
    expect(state.news.log.some((e) => e.kind === 'nuclearTest')).toBe(true);
  });

  it('a strike devastates the province, shocks both nations and is outrage for the user', () => {
    const state = atWar();
    const a = get(state, 'n001');
    const war = state.wars[0]!;
    const enemy = get(state, war.defender);
    give(a, 'ballistic_missiles', 'nuclear_fission', 'atomic_weapons');
    a.nuclear.warheads = 3;
    a.nuclear.tested = true;
    give(enemy, 'nuclear_fission');
    enemy.research.techs = enemy.research.techs.filter((t) => t !== 'missile_defence');
    const province = enemy.provinces.find((p) => p !== enemy.capital)!;
    expect(cannotStrike(state, a, war.id, province, content)).toBeNull();
    expect(bestDelivery(a, enemy, content)?.delivery).toBe('missile');
    // Force a hit by sampling ticks until the roll succeeds.
    let hit = false;
    for (let t = 0; t < 40 && !hit; t++) {
      state.tick += 1000;
      a.nuclear.lastStrike = -1;
      a.nuclear.warheads = 3;
      const stab = enemy.resources.stability;
      const pop = enemy.population;
      hit = launchStrike(state, a, war.id, province, content).hit;
      if (hit) {
        expect(state.provinceState[province]!.devastation).toBe(1);
        expect(enemy.population).toBeLessThan(pop);
        expect(enemy.resources.stability).toBeLessThan(stab);
      }
    }
    expect(hit).toBe(true);
    expect(a.diplomacy.betrayal).toBeGreaterThan(0);
    expect(state.news.log.some((e) => e.kind === 'nuclearStrike')).toBe(true);
  });

  it('strike rules: warheads, war, enemy province and cooldown', () => {
    const state = atWar();
    const a = get(state, 'n001');
    const war = state.wars[0]!;
    const enemy = get(state, war.defender);
    const province = enemy.provinces[0]!;
    expect(cannotStrike(state, a, war.id, province, content)).toBe('no warheads');
    a.nuclear.warheads = 2;
    a.research.techs = a.research.techs.filter(
      (t) => !['strategic_bombers', 'ballistic_missiles', 'ballistic_submarines'].includes(t),
    );
    expect(cannotStrike(state, a, war.id, province, content)).toBe('no way to deliver it');
    give(a, 'ballistic_missiles');
    expect(cannotStrike(state, a, war.id, a.provinces[0]!, content)).toBe('not an enemy province');
    expect(cannotStrike(state, a, 'nope', province, content)).toBe('not in that war');
    state.provinceState[province]!.devastation = 1;
    expect(cannotStrike(state, a, war.id, province, content)).toBe('already devastated');
    state.provinceState[province]!.devastation = 0;
    a.nuclear.lastStrike = state.tick;
    expect(cannotStrike(state, a, war.id, province, content)).toBe('strike cooldown');
  });

  it('devastation cuts yields and heals slowly', () => {
    const state = cloneData(makeWorld(5));
    const n = get(state, 'n001');
    const p = n.provinces[0]!;
    state.provinceState[p]!.devastation = 1;
    updateNuclear(state, n, content);
    expect(state.provinceState[p]!.devastation).toBeLessThan(1);
    expect(state.provinceState[p]!.devastation).toBeGreaterThan(0.99);
  });

  it('known nuclear powers and their allies deter', () => {
    const state = cloneData(makeWorld(5));
    const a = get(state, 'n001');
    expect(deterrenceOf(state, a, content)).toBe(0);
    a.nuclear.warheads = 2;
    expect(deterrenceOf(state, a, content)).toBe(0); // not publicly known yet
    a.nuclear.tested = true;
    expect(deterrenceOf(state, a, content)).toBe(content.balance.nuclear.deterrence);
  });

  it('nuclear disasters only happen to nations with the tech or a programme', () => {
    const state = cloneData(makeWorld(5));
    const n = get(state, 'n001');
    const reactor = content.events.templates.find((t) => t.id === 'reactor_accident')!;
    const test = content.events.templates.find((t) => t.id === 'test_accident')!;
    n.research.techs = n.research.techs.filter((t) => t !== 'nuclear_fission');
    expect(conditionsHold(state, n, reactor.when, content)).toBe(false);
    give(n, 'nuclear_fission');
    expect(conditionsHold(state, n, reactor.when, content)).toBe(true);
    expect(conditionsHold(state, n, test.when, content)).toBe(false);
    n.nuclear.programme = true;
    expect(conditionsHold(state, n, test.when, content)).toBe(true);
  });
});
