import { describe, expect, it } from 'vitest';
import { cloneData, defaultContent, stateHash, tick } from '../src';
import type { GameState } from '../src';
import { makeWorld, rejections, run } from './helpers';

function withScandal(state: GameState): GameState {
  const nation = state.nations[0]!;
  nation.aiControlled = false;
  nation.events.pending.push({
    uid: nation.events.nextUid++,
    template: 'ministerScandal',
    since: state.tick,
    ministry: 'finance',
    ministerName: nation.cabinet.find((m) => m.ministry === 'finance')!.name,
    faction: nation.cabinet.find((m) => m.ministry === 'finance')!.faction,
  });
  nation.resources.politicalCapital = 20;
  return state;
}

describe('events', () => {
  it('templates reference only known follow-ups and have a default option', () => {
    const ids = new Set(defaultContent.events.templates.map((t) => t.id));
    for (const t of defaultContent.events.templates) {
      expect(t.options.some((o) => o.default)).toBe(true);
      for (const o of t.options) {
        for (const s of o.effects.schedule ?? []) expect(ids.has(s.event)).toBe(true);
      }
    }
  });

  it('resolving a scandal by firing the minister costs political capital and replaces them', () => {
    const state = withScandal(makeWorld(3));
    const nation = state.nations[0]!;
    const oldName = nation.cabinet.find((m) => m.ministry === 'finance')!.name;
    const uid = nation.events.pending[0]!.uid;
    const { state: next, events } = tick(state, {
      actions: [{ type: 'resolveEvent', nationId: nation.id, uid, option: 'fire' }],
    });
    expect(rejections(events)).toEqual([]);
    const n = next.nations[0]!;
    expect(n.events.pending.some((p) => p.uid === uid)).toBe(false);
    expect(n.events.history.at(-1)).toMatchObject({ template: 'ministerScandal', option: 'fire' });
    expect(n.cabinet.find((m) => m.ministry === 'finance')!.name).not.toBe(oldName);
    expect(n.resources.politicalCapital).toBeLessThan(20);
  });

  it('refuses unknown events, unknown options and unaffordable options', () => {
    const state = withScandal(makeWorld(3));
    const nation = state.nations[0]!;
    const uid = nation.events.pending[0]!.uid;
    nation.resources.politicalCapital = 0;
    const act = (u: number, option: string) =>
      rejections(
        tick(state, { actions: [{ type: 'resolveEvent', nationId: nation.id, uid: u, option }] })
          .events,
      );
    expect(act(999, 'fire')).toHaveLength(1);
    expect(act(uid, 'nope')).toHaveLength(1);
    expect(act(uid, 'coverup')[0]!.reason).toMatch(/political capital/);
  });

  it('a covered-up scandal can schedule a leak that later becomes pending', () => {
    const state = withScandal(makeWorld(3));
    const nation = state.nations[0]!;
    const uid = nation.events.pending[0]!.uid;
    let found = false;
    // The chain roll depends on the tick, so try a few ticks.
    for (let t = 0; t < 12 && !found; t++) {
      const s = cloneData(state);
      s.tick = state.tick + t;
      const r = tick(s, {
        actions: [{ type: 'resolveEvent', nationId: nation.id, uid, option: 'coverup' }],
      });
      if (r.state.nations[0]!.events.scheduled.some((x) => x.template === 'corruptionLeak'))
        found = true;
    }
    expect(found).toBe(true);
  });

  it('unresolved events take their default option after a year', () => {
    let state = withScandal(makeWorld(3));
    const uid = state.nations[0]!.events.pending[0]!.uid;
    for (let i = 0; i < 400; i++) state = tick(state).state;
    const n = state.nations[0]!;
    expect(n.events.pending.some((p) => p.uid === uid)).toBe(false);
    expect(n.events.history.find((h) => h.template === 'ministerScandal')).toMatchObject({
      option: 'defend',
      auto: true,
    });
  });

  it('events happen in an AI world and stay deterministic', () => {
    const a = run(makeWorld(5), 365 * 10);
    const total = a.nations.reduce(
      (s, n) => s + n.events.history.length + n.events.pending.length,
      0,
    );
    expect(total).toBeGreaterThan(0);
    expect(stateHash(a)).toBe(stateHash(run(makeWorld(5), 365 * 10)));
  }, 60000);

  it('minister proposals exist for every ministry and can be declined for free', () => {
    for (const m of ['finance', 'interior', 'foreign', 'defence', 'industry', 'intelligence']) {
      const t = defaultContent.events.templates.find(
        (x) => x.target?.ministry === m && x.severity === 'minor' && x.id.startsWith('proposal'),
      );
      expect(t, m).toBeDefined();
      expect(t!.options.find((o) => o.default)!.cost).toBe(0);
    }
  });

  it('a nation sees something to read or decide about once a month on average', () => {
    const state = run(makeWorld(5), 365);
    const per = state.nations.map((n) => n.events.history.length + n.events.pending.length);
    const mean = per.reduce((a, b) => a + b, 0) / per.length / 12;
    expect(mean).toBeGreaterThan(0.6);
    expect(mean).toBeLessThan(2.5);
  }, 60000);
});
