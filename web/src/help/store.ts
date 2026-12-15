import { useSyncExternalStore } from 'react';
import type { AdvisorNote } from './advisor';
import tips from './tips.json';

/** What the helper remembers in this browser (not part of a save, never shared in multiplayer). */
interface HelpState {
  seenTips: string[];
  /** Checklist ids ticked off. */
  done: string[];
  checklistDismissed: boolean;
  /** Month index each alert was last shown, for rate limiting. */
  lastAlert: Record<string, number>;
}

export interface LoggedNote extends AdvisorNote {
  date: string;
  read: boolean;
}

const KEY = 'nationbox.help';
const empty = (): HelpState => ({
  seenTips: [],
  done: [],
  checklistDismissed: false,
  lastAlert: {},
});

function load(): HelpState {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    return raw ? { ...empty(), ...(JSON.parse(raw) as Partial<HelpState>) } : empty();
  } catch {
    return empty();
  }
}

let state = load();
/** Notes for the running game (kept in memory; the alerts re-appear if the page is reloaded). */
let log: LoggedNote[] = [];
let version = 0;
const listeners = new Set<() => void>();

function emit(save: boolean): void {
  version++;
  if (save) {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      // Storage may be unavailable; the helper still works for this visit.
    }
  }
  for (const l of listeners) l();
}

export const helpState = (): HelpState => state;
export const helpLog = (): LoggedNote[] => log;

export function seeTip(panel: string): void {
  if (state.seenTips.includes(panel)) return;
  state = { ...state, seenTips: [...state.seenTips, panel] };
  emit(true);
}

/** Tick a first-steps item (a no-op once done). */
export function markHelp(id: string): void {
  if (state.done.includes(id)) return;
  state = { ...state, done: [...state.done, id] };
  emit(true);
}

export function dismissChecklist(): void {
  state = { ...state, checklistDismissed: true };
  emit(true);
}

export function resetHelp(): void {
  state = empty();
  emit(true);
}

export function recordAlerts(notes: AdvisorNote[], date: string, month: number): void {
  if (notes.length === 0) return;
  const lastAlert = { ...state.lastAlert };
  for (const n of notes) lastAlert[n.id] = month;
  state = { ...state, lastAlert };
  log = [...notes.map((n) => ({ ...n, date, read: false })), ...log].slice(0, 40);
  emit(true);
}

export function markNotesRead(): void {
  if (log.every((n) => n.read)) return;
  log = log.map((n) => ({ ...n, read: true }));
  emit(false);
}

export function clearLog(): void {
  log = [];
  emit(false);
}

/** Subscribe to the helper's state (re-renders on any change). */
export function useHelp(): { state: HelpState; log: LoggedNote[] } {
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
  );
  return { state, log };
}

export const CHECKLIST = tips.checklist;
