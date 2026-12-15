import { describe, expect, it } from 'vitest';
import { applyActions, cloneData, defaultContent, takeControl, tick } from '../src';
import type { Action, GameState } from '../src';
import { updateLeaders } from '../src/systems/leaders';
import {
  applyOppositionAction,
  resolveElection,
  updateOpposition,
  voteOut,
  winChance,
  winChanceFor,
} from '../src/systems/opposition';
import { Rng } from '../src';
import { makeWorld } from './helpers';

const content = defaultContent;
const get = (s: GameState, id: string) => s.nations.find((n) => n.id === id)!;

/** A democracy the player rules (nation n001) that is then voted out. */
function voted(seed = 5): { state: GameState; id: string } {
  const state = cloneData(takeControl(makeWorld(seed), 'n001'));
  const nation = get(state, 'n001');
  nation.government = 'democracy';
  voteOut(state, nation, Rng.fromSeed('t', 1), content);
  return { state, id: 'n001' };
}

describe('opposition play', () => {
  it('voting out the player hands the nation to the AI and starts the opposition', () => {
    const state = cloneData(takeControl(makeWorld(5), 'n001'));
    const nation = get(state, 'n001');
    nation.government = 'democracy';
    const name = nation.leader.name;
    voteOut(state, nation, Rng.fromSeed('t', 1), content);
    expect(nation.aiControlled).toBe(true);
    expect(nation.leader.name).not.toBe(name);
    expect(state.opposition?.leader.name).toBe(name);
    expect(state.opposition?.support).toBe(content.balance.opposition.startSupport);
  });

  it('a player democracy can lose an election; other governments cannot be voted out', () => {
    const lose = (government: 'democracy' | 'authoritarian'): boolean => {
      const state = cloneData(takeControl(makeWorld(5), 'n001'));
      const nation = get(state, 'n001');
      nation.government = government;
      nation.parliament.mandate = 0;
      for (let i = 0; i < 40 && !state.opposition; i++) {
        state.tick += 1;
        updateLeaders(state, nation, true, content);
      }
      return state.opposition !== null;
    };
    expect(lose('democracy')).toBe(true);
    expect(lose('authoritarian')).toBe(false);
  });

  it('winning an election returns the player to office with their own leader', () => {
    const { state, id } = voted();
    const nation = get(state, id);
    const name = state.opposition!.leader.name;
    state.opposition!.support = 1;
    nation.parliament.mandate = 1;
    expect(winChance(state, nation, content)).toBeCloseTo(content.balance.opposition.winMax);
    for (let i = 0; i < 60 && state.opposition; i++) {
      state.tick += 1;
      resolveElection(state, nation, Rng.fromSeed('e', state.tick), content);
    }
    expect(state.opposition).toBeNull();
    expect(nation.aiControlled).toBe(false);
    expect(nation.leader.name).toBe(name);
  });

  it('losing an election costs support and clears deals but keeps the player in opposition', () => {
    const { state, id } = voted();
    const nation = get(state, id);
    state.opposition!.support = 0;
    state.opposition!.deals = ['business'];
    nation.parliament.mandate = 1;
    const won = resolveElection(state, nation, Rng.fromSeed('e', 1), content);
    expect(won).toBe(false);
    expect(state.opposition?.lost).toBe(1);
    expect(state.opposition?.deals).toEqual([]);
  });

  it('campaigning raises support for political capital and fails without it', () => {
    const { state, id } = voted();
    const o = state.opposition!;
    const before = o.support;
    const pc = o.politicalCapital;
    expect(applyOppositionAction(state, { type: 'campaign', nationId: id }, content).ok).toBe(true);
    expect(o.support).toBeGreaterThan(before);
    expect(o.politicalCapital).toBe(pc - content.balance.opposition.campaignCost);
    o.politicalCapital = 0;
    expect(applyOppositionAction(state, { type: 'campaign', nationId: id }, content).ok).toBe(
      false,
    );
  });

  it('exposing a real scandal is cheaper and pays more than a false accusation', () => {
    const a = voted();
    const b = voted();
    const gov = get(a.state, a.id);
    gov.events.pending.push({
      uid: 99,
      template: 'ministerScandal',
      since: a.state.tick,
      ministry: null,
      ministerName: null,
      faction: null,
    });
    const real = applyOppositionAction(a.state, { type: 'exposeScandal', nationId: a.id }, content);
    const fake = applyOppositionAction(b.state, { type: 'exposeScandal', nationId: b.id }, content);
    expect(real.ok && fake.ok).toBe(true);
    const o = content.balance.opposition;
    expect(a.state.opposition!.politicalCapital).toBe(o.startCapital - o.exposeCostReal);
    expect(b.state.opposition!.politicalCapital).toBe(o.startCapital - o.exposeCostFalse);
    expect(a.state.opposition!.support).toBeGreaterThan(o.startSupport);
    // Not again within the cooldown.
    expect(
      applyOppositionAction(a.state, { type: 'exposeScandal', nationId: a.id }, content).ok,
    ).toBe(false);
  });

  it('opposes only a recently changed law, once', () => {
    const { state, id } = voted();
    const gov = get(state, id);
    expect(
      applyOppositionAction(
        state,
        { type: 'opposeLaw', nationId: id, category: 'economy' },
        content,
      ).ok,
    ).toBe(false);
    state.tick = 1000;
    gov.laws.economy.since = state.tick - 10;
    gov.laws.economy.from = 0;
    gov.laws.economy.level = 2;
    const first = applyOppositionAction(
      state,
      { type: 'opposeLaw', nationId: id, category: 'economy' },
      content,
    );
    const again = applyOppositionAction(
      state,
      { type: 'opposeLaw', nationId: id, category: 'economy' },
      content,
    );
    expect(first.ok).toBe(true);
    expect(again.ok).toBe(false);
  });

  it('deals are limited and a no-confidence vote can force an early election', () => {
    const { state, id } = voted();
    const o = state.opposition!;
    o.politicalCapital = 40;
    for (const faction of ['military', 'business', 'workers'] as const) {
      expect(
        applyOppositionAction(state, { type: 'strikeDeal', nationId: id, faction }, content).ok,
      ).toBe(true);
    }
    expect(
      applyOppositionAction(
        state,
        { type: 'strikeDeal', nationId: id, faction: 'regional' },
        content,
      ).ok,
    ).toBe(false);
    const gov = get(state, id);
    gov.government = 'democracy';
    gov.parliament.mandate = 1;
    o.support = 1;
    state.tick = 5000;
    gov.parliament.nextElection = 99999;
    const r = applyOppositionAction(state, { type: 'callConfidenceVote', nationId: id }, content);
    expect(r.ok).toBe(true);
    expect(gov.parliament.nextElection).toBe(5000);
  });

  it('rejects opposition actions when the player is not in opposition', () => {
    const state = makeWorld(5);
    const r = applyActions(state, [{ type: 'campaign', nationId: 'n001' } satisfies Action]);
    expect(r.outcomes[0]?.ok).toBe(false);
  });

  it("support drifts toward the government's disapproval and capital regrows", () => {
    const { state, id } = voted();
    const o = state.opposition!;
    get(state, id).parliament.mandate = 0.2;
    o.politicalCapital = 0;
    for (let i = 0; i < 400; i++) updateOpposition(state, content);
    expect(o.support).toBeGreaterThan(content.balance.opposition.startSupport);
    expect(o.politicalCapital).toBeGreaterThan(0);
  });

  it('a coup in the shadowed nation ends the game', () => {
    const { state, id } = voted();
    // Make the conspiracy build and strike within a few ticks.
    const hot = cloneData(content);
    hot.balance.leaders.coupBase = 1000;
    Object.assign(hot.balance.coups, {
      survivesFailure: false,
      grumbleMonths: 0,
      plotMonths: 0,
      advancePerYear: 1e9,
      attemptPerYear: 1e9,
      startFactor: 1e9,
    });
    let s: GameState = state;
    get(s, id).resources.stability = 0;
    for (let i = 0; i < 20 && !s.gameOver; i++) s = tick(s, { actions: [] }, hot).state;
    expect(s.gameOver).toMatchObject({ nationId: id, cause: 'coup' });
    expect(s.opposition).toBeNull();
  });

  it('a popular government is harder to beat, but support at its natural level is not hopeless', () => {
    const b = content.balance.opposition;
    // Support has settled at 1 - mandate: the chance is the base chance minus the incumbency edge.
    expect(winChanceFor(0.5, 0.5, 0, content)).toBeCloseTo(b.baseChance);
    const popular = winChanceFor(0.3, 0.7, 0, content);
    expect(popular).toBeCloseTo(b.baseChance - b.incumbentEdge * 0.2);
    expect(popular).toBeGreaterThan(b.winMin);
    // A good campaign (+0.1 support) buys it back.
    expect(winChanceFor(0.4, 0.7, 0, content)).toBeGreaterThan(popular + 0.15);
  });
});
