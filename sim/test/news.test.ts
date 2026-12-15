import { describe, expect, it } from 'vitest';
import { cloneData, defaultContent, domesticPaper, issueTicks, tick, worldPaper } from '../src';
import type { GameState, NewsEntry } from '../src';
import { makeWorld, rejections, run } from './helpers';

const T = (s: GameState): number => issueTicks(s, defaultContent);
const get = (s: GameState, id: string) => s.nations.find((n) => n.id === id)!;
function at(s: GameState, offset: number): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map, tick: s.tick + offset };
}
function entry(state: GameState, issue: number, subject: string, id: number): NewsEntry {
  return {
    id,
    tick: issue * T(state) + 1,
    kind: 'event',
    nations: [subject],
    subject,
    polarity: 'bad',
    detail: 'strike',
    importance: 2,
    planted: null,
    debunked: false,
  };
}

describe('news log', () => {
  it('records wars, treaties and tech from a normal run', () => {
    const state = run(makeWorld(5), 365 * 6);
    expect(state.news.log.length).toBeGreaterThan(0);
    for (const e of state.news.log) {
      expect(e.nations.length).toBeGreaterThan(0);
      expect(state.nations.some((n) => n.id === e.subject)).toBe(true);
    }
    // Old stories are pruned, so check how many were recorded rather than which kinds are left.
    expect(state.news.nextId).toBeGreaterThan(10);
  });

  it('is deterministic and the log stays capped', () => {
    const a = run(makeWorld(5), 365 * 3);
    const b = run(makeWorld(5), 365 * 3);
    expect(a.news).toEqual(b.news);
    expect(a.news.log.length).toBeLessThanOrEqual(defaultContent.balance.newspaper.logKept);
  });
});

describe('world paper bias', () => {
  it('a free press reports bad news, a state press often hides or spins it', () => {
    const state = makeWorld(3);
    const [free, stateRun, watcher] = state.nations;
    free!.laws.pressFreedom.level = 2;
    stateRun!.laws.pressFreedom.level = 0;
    state.news.log = [];
    let id = 1;
    for (let issue = 0; issue < 40; issue++) {
      state.news.log.push(
        entry(state, issue, free!.id, id++),
        entry(state, issue, stateRun!.id, id++),
      );
    }
    let freeShown = 0;
    let stateShown = 0;
    let stateHonest = 0;
    for (let issue = 0; issue < 40; issue++) {
      const paper = worldPaper(state, watcher!, issue, defaultContent);
      for (const s of paper.stories) {
        if (s.nations[0] === free!.id) freeShown++;
        if (s.nations[0] === stateRun!.id) {
          stateShown++;
          if (s.tag === 'reliable') stateHonest++;
        }
      }
    }
    expect(freeShown).toBe(40);
    expect(stateShown).toBeLessThan(40);
    expect(stateHonest).toBeLessThan(stateShown);
  });

  it('an observer with a strong agent network sees through the state press', () => {
    const state = makeWorld(3);
    const [, stateRun, watcher] = state.nations;
    stateRun!.laws.pressFreedom.level = 0;
    watcher!.intel.network[stateRun!.id] = 1;
    state.news.log = [];
    for (let issue = 0; issue < 30; issue++)
      state.news.log.push(entry(state, issue, stateRun!.id, issue + 1));
    let shown = 0;
    let seen = 0;
    for (let issue = 0; issue < 30; issue++) {
      for (const s of worldPaper(state, watcher!, issue, defaultContent).stories) {
        if (s.nations[0] !== stateRun!.id) continue;
        shown++;
        if (s.tag === 'state press') throw new Error('should have been seen through');
        if (s.tag === 'intelligence') seen++;
      }
    }
    expect(shown).toBe(30);
    expect(seen).toBeGreaterThan(0);
  });

  it('is the same every time it is asked for', () => {
    const state = run(makeWorld(5), 365 * 3);
    const n = state.nations[0]!;
    const issue = Math.floor(state.tick / T(state)) - 1;
    expect(worldPaper(state, n, issue, defaultContent)).toEqual(
      worldPaper(state, n, issue, defaultContent),
    );
  });

  it('an empty month prints a quiet issue', () => {
    const state = makeWorld(3);
    const paper = worldPaper(state, null, 0, defaultContent);
    expect(paper.stories).toHaveLength(1);
    expect(paper.stories[0]!.headline).toMatch(/quiet/i);
  });
});

describe('propaganda', () => {
  it('plants a rumour that other nations read, and exposure retracts it', () => {
    const base = makeWorld(3);
    const rel = base.relations[0]!;
    const [a, b] = [rel.a, rel.b];
    const third = base.nations.find((n) => n.id !== a && n.id !== b)!;
    for (const n of base.nations) {
      n.resources.politicalCapital = 50;
      n.resources.treasury = 1000;
    }
    get(base, a).intel.network[b] = 1;
    let planted: GameState | null = null;
    let exposed: GameState | null = null;
    for (let i = 0; i < 80 && (!planted || !exposed); i++) {
      const s = tick(at(base, i * 5), {
        actions: [{ type: 'runOperation', nationId: a, op: 'propaganda', target: b }],
      });
      expect(rejections(s.events)).toEqual([]);
      const rumours = s.state.news.log.filter((e) => e.kind === 'rumour');
      if (rumours.length > 0 && !rumours[0]!.debunked) planted = planted ?? s.state;
      if (rumours.length > 0 && rumours[0]!.debunked) exposed = exposed ?? s.state;
    }
    expect(planted).not.toBeNull();
    const issue = Math.floor(planted!.news.log[0]!.tick / T(planted!));
    const paper = worldPaper(planted!, get(planted!, third.id), issue, defaultContent);
    expect(paper.stories.some((s) => s.tag === 'rumour')).toBe(true);
    expect(exposed).not.toBeNull();
    const issue2 = Math.floor(
      exposed!.news.log.find((e) => e.kind === 'rumour')!.tick / T(exposed!),
    );
    const paper2 = worldPaper(exposed!, get(exposed!, third.id), issue2, defaultContent);
    expect(paper2.stories.some((s) => s.tag === 'retracted')).toBe(true);
  });
});

describe('domestic paper', () => {
  it('a free paper tells the hungry truth, a state paper boasts', () => {
    const state = makeWorld(3);
    const n = state.nations[0]!;
    n.lastTick.resources.satisfaction.food = 0.5;
    n.laws.pressFreedom.level = 2;
    const free = domesticPaper(state, n, 5, defaultContent);
    expect(free.press).toBe('free');
    expect(free.stories.some((s) => s.headline === 'Bread is scarce')).toBe(true);
    n.laws.pressFreedom.level = 0;
    const censored = domesticPaper(state, n, 5, defaultContent);
    expect(censored.stories.some((s) => s.headline === 'Bread is scarce')).toBe(false);
    expect(censored.stories.some((s) => s.headline === 'Harvest plan on track')).toBe(true);
  });

  it('a recent event shows up in the domestic paper, and the pages vary by issue', () => {
    const state = makeWorld(3);
    const n = state.nations[0]!;
    n.laws.pressFreedom.level = 2;
    n.events.history.push({
      template: 'coldWinter',
      tick: state.tick,
      option: 'relief',
      auto: false,
      ministerName: null,
    });
    const paper = domesticPaper(state, n, 5, defaultContent);
    expect(paper.stories.some((s) => s.headline.startsWith('A cold winter'))).toBe(true);
    n.events.history = [];
    const headlines = new Set<string>();
    for (let issue = 0; issue < 30; issue++)
      for (const s of domesticPaper(state, n, issue, defaultContent).stories)
        headlines.add(s.headline);
    expect(headlines.size).toBeGreaterThan(4);
  });

  it('under censorship angry factions leak pamphlets; a free press has none', () => {
    const state = makeWorld(3);
    const n = state.nations[0]!;
    n.factions.find((f) => f.id === 'workers')!.approval = 0.05;
    n.laws.pressFreedom.level = 0;
    let pamphlets = 0;
    for (let issue = 0; issue < 20; issue++) {
      pamphlets += domesticPaper(state, n, issue, defaultContent).stories.filter(
        (s) => s.tag === 'pamphlet',
      ).length;
    }
    expect(pamphlets).toBeGreaterThan(0);
    n.laws.pressFreedom.level = 2;
    for (let issue = 0; issue < 20; issue++) {
      expect(
        domesticPaper(state, n, issue, defaultContent).stories.filter((s) => s.tag === 'pamphlet'),
      ).toHaveLength(0);
    }
  });
});
