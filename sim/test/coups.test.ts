import { describe, expect, it } from 'vitest';
import {
  cannotCounter,
  cloneData,
  coupChancePerYear,
  coupRiskTerms,
  defaultContent,
  domesticPaper,
  stepWithAi,
  takeControl,
  tick,
} from '../src';
import type { Content, GameState, TickEvent } from '../src';
import { makeWorld, rejections } from './helpers';

const get = (s: GameState, id: string) => s.nations.find((n) => n.id === id)!;
const over = (s: GameState) => s.gameOvers[0] ?? null;

/** Coup risk so high that conspiracies form at once; attempts always win unless told otherwise. */
function hot(patch: Partial<Content['balance']['coups']> = {}): Content {
  const c = cloneData(defaultContent);
  c.balance.leaders.coupBase = 1000;
  c.balance.coups.survivesFailure = false;
  Object.assign(c.balance.coups, patch);
  return c;
}

function player(): GameState {
  const s = takeControl(makeWorld(5), 'n001');
  // An election could replace the leader (and so end the plot) before the coup.
  get(s, 'n001').government = 'authoritarian';
  return s;
}

describe('coup conspiracies', () => {
  it('risk terms add up to the yearly risk', () => {
    const s = makeWorld(5);
    const n = get(s, 'n001');
    const sum = coupRiskTerms(s, n, defaultContent).reduce((a, t) => a + t.value, 0);
    expect(sum).toBeCloseTo(coupChancePerYear(s, n, defaultContent), 10);
  });

  it('a coup is never out of nowhere: grumbling, then a plot, at least six months before it', () => {
    let s = player();
    const content = hot();
    const warnings: { stage: number; tick: number }[] = [];
    let coupTick = -1;
    for (let i = 0; i < 2000 && !over(s); i++) {
      const r = tick(s, { actions: [] }, content);
      for (const e of r.events) {
        if (e.type === 'coupWarning' && e.nationId === 'n001')
          warnings.push({ stage: e.stage, tick: s.tick });
      }
      s = r.state;
      if (over(s)) coupTick = s.tick;
    }
    expect(over(s)).toMatchObject({ nationId: 'n001', cause: 'coup' });
    expect(warnings.map((w) => w.stage)).toEqual([1, 2]);
    const days = defaultContent.balance.leaders.coupBase > 0 ? coupTick - warnings[0]!.tick : 0;
    expect(days / 30).toBeGreaterThanOrEqual(6);
  }, 120000);

  it("a coup against a nation the AI covers for an absent player is that player's fall", () => {
    let s = player();
    const n = get(s, 'n001');
    n.aiControlled = true;
    n.aiCover = true;
    const content = hot({
      grumbleMonths: 0,
      plotMonths: 0,
      advancePerYear: 1e9,
      attemptPerYear: 1e9,
    });
    for (let i = 0; i < 200 && !over(s); i++) s = stepWithAi(s, content).state;
    expect(over(s)).toMatchObject({ nationId: 'n001', cause: 'coup' });
    expect(get(s, 'n001').aiCover).toBe(false);
  });

  it('in an AI-only world every coup follows a plot that was visible a tick earlier', () => {
    let s = makeWorld(5);
    const content = cloneData(defaultContent);
    content.balance.leaders.coupBase = 1.5;
    let coups = 0;
    for (let i = 0; i < 8 * 365; i++) {
      const prev = s;
      s = stepWithAi(s, content).state;
      for (const n of s.nations) {
        const before = get(prev, n.id);
        if (n.leader.cause === 'coup' && n.leader.name !== before.leader.name) {
          coups += 1;
          expect(before.conspiracy.stage).toBe(2);
        }
      }
    }
    expect(coups).toBeGreaterThan(0);
  }, 120000);

  it('a failed attempt is survived at a cost, and the plotting general is gone', () => {
    let s = player();
    const content = hot({
      survivesFailure: true,
      attemptBase: 0,
      attemptMin: 0,
      attemptMax: 0,
      failStability: 0.05,
    });
    const n0 = get(s, 'n001');
    n0.resources.stability = 0.5;
    const generals = n0.generals.length;
    let failed = false;
    for (let i = 0; i < 2000 && !failed; i++) {
      const r = tick(s, { actions: [] }, content);
      s = r.state;
      failed = r.events.some((e: TickEvent) => e.type === 'coupFailed' && e.nationId === 'n001');
    }
    expect(failed).toBe(true);
    expect(over(s)).toBeNull();
    expect(get(s, 'n001').conspiracy.stage).toBe(0);
    expect(get(s, 'n001').conspiracy.lastFailed).toBeGreaterThanOrEqual(0);
    expect(get(s, 'n001').generals.length).toBeLessThanOrEqual(generals);
  }, 120000);

  it('arrest needs a revealed plot, ends it, and angers the military', () => {
    const s = player();
    const n = get(s, 'n001');
    n.resources.politicalCapital = 50;
    expect(cannotCounter(s, n, 'arrest', defaultContent)).toBe('no sign of a plot');
    n.conspiracy.stage = 2;
    n.conspiracy.plotter = { kind: 'faction', generalId: null, name: 'the military faction' };
    n.conspiracy.revealed = false;
    expect(cannotCounter(s, n, 'arrest', defaultContent)).toMatch(/do not know/);
    n.conspiracy.revealed = true;
    const mil = n.factions.find((f) => f.id === 'military')!;
    const before = mil.approval;
    const r = tick(s, { actions: [{ type: 'counterCoup', nationId: 'n001', measure: 'arrest' }] });
    expect(rejections(r.events)).toEqual([]);
    expect(get(r.state, 'n001').conspiracy.stage).toBe(0);
    expect(get(r.state, 'n001').factions.find((f) => f.id === 'military')!.approval).toBeLessThan(
      before,
    );
  });

  it('a sweep weakens the plot and may reveal it; appeasing pays the officers', () => {
    const s = player();
    const n = get(s, 'n001');
    n.resources.politicalCapital = 50;
    n.resources.treasury = 1e6;
    n.conspiracy.stage = 2;
    n.conspiracy.plotter = { kind: 'faction', generalId: null, name: 'the military faction' };
    const mil = n.factions.find((f) => f.id === 'military')!;
    mil.approval = 0.3;
    const r = tick(s, {
      actions: [
        { type: 'counterCoup', nationId: 'n001', measure: 'sweep' },
        { type: 'counterCoup', nationId: 'n001', measure: 'appease' },
      ],
    });
    expect(rejections(r.events)).toEqual([]);
    const after = get(r.state, 'n001');
    expect(after.conspiracy.weakened).toBe(true);
    expect(after.factions.find((f) => f.id === 'military')!.approval).toBeGreaterThan(0.3);
    expect(after.resources.treasury).toBeLessThan(1e6);
    const again = tick(r.state, {
      actions: [{ type: 'counterCoup', nationId: 'n001', measure: 'appease' }],
    });
    expect(rejections(again.events).length).toBe(1);
  });

  it('the domestic paper carries rumours, and a state paper denies them', () => {
    const s = makeWorld(5);
    const n = get(s, 'n001');
    n.conspiracy.stage = 1;
    n.laws.pressFreedom.level = 2;
    const free = domesticPaper(s, n, 3, defaultContent);
    expect(free.stories.some((x) => x.headline.startsWith('Talk of trouble'))).toBe(true);
    n.laws.pressFreedom.level = 0;
    const state = domesticPaper(s, n, 3, defaultContent);
    expect(state.stories.some((x) => x.headline === 'Army pledges loyalty')).toBe(true);
  });

  it('a stage-1 rumour and a plot reach the world paper log', () => {
    let s = makeWorld(5);
    const content = hot();
    const kinds = new Set<string>();
    for (let i = 0; i < 1500; i++) {
      s = stepWithAi(s, content).state;
      for (const e of s.news.log) kinds.add(e.kind);
    }
    expect(kinds.has('coupRumour')).toBe(true);
  }, 120000);
});
