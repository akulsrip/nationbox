import { monthsUntilEmpty, netPerYear } from '@nationbox/sim';
import type { Snapshot } from '../protocol';
import tips from './tips.json';

export interface AdvisorNote {
  /** Stable key, used for rate limiting. */
  id: keyof typeof tips.alerts;
  text: string;
  /** The panel that helps, as a bottom-bar panel id. */
  panel: string;
}

const note = (id: keyof typeof tips.alerts): AdvisorNote => ({
  id,
  text: tips.alerts[id].text,
  panel: tips.alerts[id].panel,
});

/**
 * Problems worth telling the player about, computed from the snapshot alone (so it also works for
 * each player in multiplayer). Pure: the caller decides how often to show them.
 */
export function advisorNotes(snap: Snapshot, nationId: string): AdvisorNote[] {
  const n = snap.nations.find((x) => x.id === nationId);
  if (!n) return [];
  const out: AdvisorNote[] = [];
  const revenue = Math.max(1e-9, n.lastTick.revenue);
  if (n.resources.treasury < revenue * 0.05) out.push(note('treasury'));
  if (n.lastTick.resources.satisfaction.food < 0.85) out.push(note('food'));
  if (n.resources.stability < 0.35) out.push(note('stability'));
  const atWar = snap.wars.some((w) => w.attacker === n.id || w.defender === n.id);
  if (atWar && n.resources.warSupport < 0.25) out.push(note('warSupport'));
  const net = netPerYear(n.cash);
  if (net < -revenue * 0.02) out.push(note('deficit'));
  const months = monthsUntilEmpty(n);
  if (months !== null && months < 12) out.push(note('runningOut'));
  if (n.cash.cut > 0.02) out.push(note('cut'));
  if (n.cash.expense.imports > revenue * 0.25) out.push(note('imports'));
  if (n.conspiracy.stage >= 1) out.push(note('coup'));
  if (n.policy.budget.research < 0.03) out.push(note('research'));
  if (n.debt.principal > 0 && n.debt.missedYears > 0) out.push(note('debt'));
  if (n.provinces.some((p) => (snap.provinceState[p]?.rebels ?? 0) >= 0.3))
    out.push(note('rebels'));
  return out;
}

/** An alert is repeated no sooner than this many months after it was last shown. */
export const REPEAT_MONTHS = 6;

/** Whole months since year 0, for rate limiting. */
export const monthIndex = (date: { year: number; month: number }): number =>
  date.year * 12 + date.month - 1;

/**
 * The notes to show now: those whose condition holds and which were not shown within
 * `REPEAT_MONTHS`. `last` maps note id to the month index it was last shown.
 */
export function dueNotes(
  notes: AdvisorNote[],
  last: Record<string, number>,
  now: number,
): AdvisorNote[] {
  return notes.filter((x) => now - (last[x.id] ?? -1e9) >= REPEAT_MONTHS);
}
