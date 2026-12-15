import { describe, expect, it } from 'vitest';
import {
  ageOf,
  cloneData,
  coupChancePerYear,
  defaultContent,
  stateHash,
  stepWithAi,
  takeControl,
  tick,
} from '../src';
import type { Content, GameState } from '../src';
import { makeWorld, rejections } from './helpers';

const over = (s: GameState) => s.gameOvers[0] ?? null;

const get = (s: GameState, id: string) => s.nations.find((n) => n.id === id)!;

function withLeaders(patch: Partial<Content['balance']['leaders']>): Content {
  const c = cloneData(defaultContent);
  Object.assign(c.balance.leaders, patch);
  // Elections would replace the leader first.
  c.balance.leaders.electionReplaceChance = 0;
  c.balance.leaders.termLimitYears = 1e6;
  // Every attempt succeeds, so the test follows a conspiracy through to the coup.
  c.balance.coups.survivesFailure = false;
  return c;
}

/** Tick until `done` holds (a conspiracy takes months to build). */
function until(s: GameState, content: Content, done: (s: GameState) => boolean): GameState {
  let state = s;
  for (let i = 0; i < 1500 && !done(state); i++)
    state = tick(state, { actions: [] }, content).state;
  return state;
}

describe('leaders', () => {
  it('every nation starts with a leader whose traits are the nation traits', () => {
    const s = makeWorld(5);
    const b = defaultContent.balance.leaders;
    for (const n of s.nations) {
      expect(n.leader.name.length).toBeGreaterThan(2);
      expect(n.leader.traits).toEqual(n.traits);
      const age = ageOf(s, n.leader);
      expect(age).toBeGreaterThanOrEqual(b.minAge);
      expect(age).toBeLessThanOrEqual(b.maxAge + b.maxStartTenure);
    }
  });

  it('AI leaders change over decades and a new leader brings new traits', () => {
    let s = makeWorld(5);
    const start = s.nations.map((n) => n.leader.name);
    for (let i = 0; i < 40 * 365; i++) s = stepWithAi(s).state;
    const changed = s.nations.filter((n, i) => n.leader.name !== start[i]);
    expect(changed.length).toBeGreaterThan(0);
    for (const n of changed) expect(n.leader.traits).toEqual(n.traits);
  }, 60000);

  it('is deterministic', () => {
    const run = (): string => {
      let s = makeWorld(5);
      for (let i = 0; i < 5 * 365; i++) s = stepWithAi(s).state;
      return stateHash(s);
    };
    expect(run()).toBe(run());
  });

  it('coup risk grows with low stability and a weak interior minister', () => {
    const s = makeWorld(5);
    const n = get(s, s.nations[0]!.id);
    n.resources.stability = 0.8;
    const calm = coupChancePerYear(s, n, defaultContent);
    n.resources.stability = 0.1;
    expect(coupChancePerYear(s, n, defaultContent)).toBeGreaterThan(calm);
    const interior = n.cabinet.find((m) => m.ministry === 'interior')!;
    interior.skill = 1;
    const strong = coupChancePerYear(s, n, defaultContent);
    interior.skill = 0;
    expect(coupChancePerYear(s, n, defaultContent)).toBeGreaterThan(strong);
  });

  it('a coup replaces the leader, makes the nation authoritarian and shows in the news', () => {
    const s = makeWorld(5);
    const democracy = s.nations.find((n) => n.government === 'democracy') ?? s.nations[0]!;
    const content = withLeaders({ coupBase: 1000, assassinBase: 0 });
    const before = democracy.leader.name;
    const after = until(s, content, (x) => get(x, democracy.id).leader.name !== before);
    const n = get(after, democracy.id);
    expect(n.leader.name).not.toBe(before);
    expect(n.leader.cause).toBe('coup');
    expect(n.government).toBe('authoritarian');
    expect(over(after)).toBeNull(); // an AI nation: the game goes on
    expect(after.news.log.some((e) => e.kind === 'coup' && e.subject === democracy.id)).toBe(true);
  });

  it('a coup against the player ends the game', () => {
    const s = takeControl(makeWorld(5), 'n001');
    const after = until(s, withLeaders({ coupBase: 1000 }), (x) => over(x) !== null);
    expect(over(after)).toMatchObject({ nationId: 'n001', cause: 'coup' });
  });

  // Elections can vote a player democracy out (see opposition play); this checks death and term limits.
  it('the player leader does not age out or hit a term limit', () => {
    let s = takeControl(makeWorld(5), 'n001');
    s = { ...s, nations: s.nations.map((n) => ({ ...n })) };
    get(s, 'n001').government = 'authoritarian';
    const content = withLeaders({
      coupBase: 0,
      assassinBase: 0,
      deathPerYear: 1,
      termLimitYears: 0,
    });
    const name = get(s, 'n001').leader.name;
    for (let i = 0; i < 12 * 365; i++) s = tick(s, { actions: [] }, content).state;
    expect(get(s, 'n001').leader.name).toBe(name);
  }, 60000);
});

describe('assassination operation', () => {
  it('kills the target leader on success and is refused without a network', () => {
    const s = makeWorld(5);
    const [a, b] = [s.relations[0]!.a, s.relations[0]!.b];
    get(s, a).aiControlled = false;
    get(s, a).resources.politicalCapital = 50;
    get(s, a).resources.treasury = 1000;
    const refused = tick(s, {
      actions: [{ type: 'runOperation', nationId: a, op: 'assassinate', target: b }],
    });
    expect(rejections(refused.events).length).toBe(1);

    get(s, a).intel.network[b] = 1;
    const content = cloneData(defaultContent);
    content.intel.operations.find((o) => o.id === 'assassinate')!.base = 100;
    const before = get(s, b).leader.name;
    const done = tick(
      s,
      { actions: [{ type: 'runOperation', nationId: a, op: 'assassinate', target: b }] },
      content,
    );
    expect(rejections(done.events)).toEqual([]);
    expect(get(done.state, b).leader.name).not.toBe(before);
    expect(get(done.state, b).leader.cause).toBe('assassination');
  });

  it('an assassination of the player ends the game', () => {
    const s = makeWorld(5);
    const [a, b] = [s.relations[0]!.a, s.relations[0]!.b];
    get(s, b).aiControlled = false;
    get(s, a).resources.politicalCapital = 50;
    get(s, a).resources.treasury = 1000;
    get(s, a).intel.network[b] = 1;
    const content = cloneData(defaultContent);
    content.intel.operations.find((o) => o.id === 'assassinate')!.base = 100;
    const done = tick(
      s,
      { actions: [{ type: 'runOperation', nationId: a, op: 'assassinate', target: b }] },
      content,
    );
    expect(over(done.state)).toMatchObject({ nationId: b, cause: 'assassination' });
  });
});
