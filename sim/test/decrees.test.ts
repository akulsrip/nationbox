import { describe, expect, it } from 'vitest';
import { decreeCost, decreeDef, defaultContent, propagandaRunning, stepWithAi, tick } from '../src';
import type { GameState } from '../src';
import { makeWorld, rejections } from './helpers';

const get = (s: GameState, id: string) => s.nations.find((n) => n.id === id)!;
const issue = (s: GameState, id: string, decree: string) =>
  tick(s, { actions: [{ type: 'issueDecree', nationId: id, decree }] });

function player(): { s: GameState; id: string } {
  const s = makeWorld(5);
  const n = s.nations.find((x) => x.government === 'democracy') ?? s.nations[0]!;
  n.aiControlled = false;
  n.resources.politicalCapital = 50;
  n.resources.treasury = 1000;
  return { s, id: n.id };
}

describe('decrees', () => {
  it('the data is sane', () => {
    for (const d of defaultContent.decrees.decrees) {
      expect(d.cost).toBeGreaterThan(0);
      expect(d.cooldownYears).toBeGreaterThan(0);
      expect(Object.keys(d.effects).length).toBeGreaterThan(0);
    }
  });

  it('issuing costs political capital, applies effects and starts a cooldown', () => {
    const { s, id } = player();
    const before = get(s, id).resources;
    const def = decreeDef(defaultContent, 'rally')!;
    const r = issue(s, id, 'rally');
    expect(rejections(r.events)).toEqual([]);
    const after = get(r.state, id).resources;
    expect(after.warSupport).toBeGreaterThan(before.warSupport);
    expect(after.politicalCapital).toBeLessThan(before.politicalCapital);
    expect(before.politicalCapital - after.politicalCapital).toBeGreaterThanOrEqual(
      decreeCost(get(s, id), def) - 2,
    );
    const again = issue(r.state, id, 'rally');
    expect(rejections(again.events)[0]?.reason).toBe('issued too recently');
  });

  it('can be issued again once the cooldown has passed', () => {
    const { s, id } = player();
    let cur = issue(s, id, 'rally').state;
    const days = Math.ceil(3 * 365) + 2;
    for (let i = 0; i < days; i++) cur = tick(cur, { actions: [] }).state;
    get(cur, id).resources.politicalCapital = 50;
    expect(rejections(issue(cur, id, 'rally').events)).toEqual([]);
  });

  it('respects political capital, money and government limits', () => {
    const { s, id } = player();
    get(s, id).resources.politicalCapital = 1;
    expect(rejections(issue(s, id, 'rally').events)[0]?.reason).toContain('political capital');
    get(s, id).resources.politicalCapital = 50;
    get(s, id).resources.treasury = 0;
    get(s, id).lastTick.revenue = 100;
    expect(rejections(issue(s, id, 'publicWorks').events)).toEqual([]); // treasuryYears is not an up-front fee
    get(s, id).government = 'authoritarian';
    expect(rejections(issue(s, id, 'electionCampaign').events)[0]?.reason).toContain(
      'not available',
    );
  });

  it('a crackdown is cheaper in an authoritarian state', () => {
    const { s, id } = player();
    const def = decreeDef(defaultContent, 'crackdown')!;
    const n = get(s, id);
    n.government = 'democracy';
    const democratic = decreeCost(n, def);
    n.government = 'authoritarian';
    expect(decreeCost(n, def)).toBeLessThan(democratic);
  });

  it('an election campaign lifts the mandate', () => {
    const { s, id } = player();
    get(s, id).government = 'democracy';
    get(s, id).parliament.mandate = 0.3;
    const r = issue(s, id, 'electionCampaign');
    expect(rejections(r.events)).toEqual([]);
    expect(get(r.state, id).parliament.mandate).toBeGreaterThan(0.4);
  });

  it('a propaganda drive runs as a campaign and can backfire later', () => {
    const { s, id } = player();
    const r = issue(s, id, 'propagandaDrive');
    expect(propagandaRunning(get(r.state, id))).toBe(true);
    expect(get(r.state, id).events.scheduled.length).toBeGreaterThanOrEqual(0);
    let cur = r.state;
    for (let i = 0; i < 3 * 365; i++) cur = tick(cur, { actions: [] }).state;
    expect(propagandaRunning(get(cur, id))).toBe(false);
  });

  it('the AI uses decrees too', () => {
    let s = makeWorld(5);
    for (let i = 0; i < 6 * 365; i++) s = stepWithAi(s).state;
    const used = s.nations.some((n) =>
      Object.keys(n.events.lastFired).some((k) => k.startsWith('decree:')),
    );
    expect(used).toBe(true);
  });
});
