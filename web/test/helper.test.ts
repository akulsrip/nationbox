import { beforeEach, describe, expect, it } from 'vitest';
import { cloneData, createWorld, defaultContent } from '@nationbox/sim';
import { snapshotOf } from '@nationbox/session';
import { advisorNotes, dueNotes, monthIndex, REPEAT_MONTHS } from '../src/help/advisor';
import { chiefName } from '../src/help/chief';
import { CHECKLIST, helpState, markHelp, recordAlerts, resetHelp, seeTip } from '../src/help/store';

/** The element at an index, or a failed test. */
function at<T>(list: readonly T[], i: number): T {
  const x = list[i];
  if (x === undefined) throw new Error(`no element ${i}`);
  return x;
}

const world = () => createWorld({ seed: 42, nations: 6 }, defaultContent);

describe('advisorNotes', () => {
  it('is quiet in a healthy start', () => {
    const state = world();
    const snap = snapshotOf(state);
    const id = at(state.nations, 0).id;
    const ids = advisorNotes(snap, id).map((n) => n.id);
    expect(ids).not.toContain('stability');
    expect(ids).not.toContain('coup');
    expect(ids).not.toContain('debt');
  });

  it('fires each trigger, each pointing at a panel', () => {
    const state = cloneData(world());
    const n = at(state.nations, 0);
    n.resources.treasury = 0;
    n.resources.stability = 0.2;
    n.policy.budget.research = 0;
    n.conspiracy.stage = 1;
    n.debt.principal = 10;
    n.debt.missedYears = 1;
    const p = at(n.provinces, 0);
    at(state.provinceState, p).rebels = 0.5;
    n.lastTick.resources.satisfaction.food = 0.5;
    const notes = advisorNotes(snapshotOf(state), n.id);
    const ids = notes.map((x) => x.id).sort();
    expect(ids).toEqual(['coup', 'debt', 'food', 'rebels', 'research', 'stability', 'treasury']);
    for (const note of notes) expect(note.panel.length).toBeGreaterThan(0);
  });

  it('only warns about war support in a war', () => {
    const state = cloneData(world());
    const n = at(state.nations, 0);
    n.resources.warSupport = 0.1;
    expect(advisorNotes(snapshotOf(state), n.id).map((x) => x.id)).not.toContain('warSupport');
  });

  it('rate-limits repeats by months', () => {
    const fake = [{ id: 'treasury' as const, text: 't', panel: 'budget' }];
    const now = monthIndex({ year: 1946, month: 3 });
    expect(dueNotes(fake, {}, now)).toHaveLength(1);
    expect(dueNotes(fake, { treasury: now - 1 }, now)).toHaveLength(0);
    expect(dueNotes(fake, { treasury: now - REPEAT_MONTHS }, now)).toHaveLength(1);
  });
});

describe('helper state', () => {
  beforeEach(() => resetHelp());

  it('ticks checklist items once and remembers seen tips', () => {
    markHelp('budget');
    markHelp('budget');
    expect(helpState().done).toEqual(['budget']);
    seeTip('laws');
    expect(helpState().seenTips).toEqual(['laws']);
    for (const c of CHECKLIST) markHelp(c.id);
    expect(helpState().done).toHaveLength(CHECKLIST.length);
    resetHelp();
    expect(helpState().done).toEqual([]);
  });

  it('records the month an alert was shown', () => {
    recordAlerts([{ id: 'treasury', text: 't', panel: 'budget' }], '1946-03-01', 23_000);
    expect(helpState().lastAlert['treasury']).toBe(23_000);
  });
});

describe('chief of staff', () => {
  it('has a stable name from the nation culture', () => {
    const state = world();
    const nation = at(state.nations, 0);
    const a = chiefName(state.map, nation);
    expect(a.length).toBeGreaterThan(3);
    expect(chiefName(state.map, nation)).toBe(a);
  });
});
