import { GameSession, LOCAL_PLAYER } from '@nationbox/session';
import type { Clock, FromWorker, ToWorker } from '@nationbox/session';

/**
 * The simulation runs here, off the main thread. The page only sends commands and reads snapshots.
 * All game logic (run loop, inbox, auto-pause, autosave) is the shared single-player GameSession;
 * this file only connects it to the browser's clock and the worker's message port.
 */
const clock: Clock = {
  now: () => Date.now(),
  iso: () => new Date().toISOString(),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

const send = (m: FromWorker): void => (self as unknown as Worker).postMessage(m);

const session = new GameSession({ mode: 'single', clock, send: (_player, m) => send(m) });

onmessage = (event: MessageEvent<ToWorker>) => session.handle(LOCAL_PLAYER, event.data);
