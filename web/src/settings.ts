import { useSyncExternalStore } from 'react';

/** Player settings kept in the browser (not part of a save). */
export interface Settings {
  /** 'major': pause on wars, big events (default). 'all': also on any inbox message. 'off': never. */
  autoPause: 'major' | 'all' | 'off';
  /** 0 to 1. */
  volume: number;
  muted: boolean;
  /** Chief of staff: first-time tips, the first-steps list and problem alerts. */
  helper: boolean;
}

const KEY = 'nationbox.settings';
const DEFAULTS: Settings = { autoPause: 'major', volume: 0.5, muted: false, helper: true };

function load(): Settings {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) } : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
}

let current = load();
const listeners = new Set<() => void>();

export const getSettings = (): Settings => current;

export function updateSettings(patch: Partial<Settings>): void {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Storage may be unavailable (private mode); the settings still apply for this visit.
  }
  for (const l of listeners) l();
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}
