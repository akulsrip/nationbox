import { createWorld, defaultContent, stepWithAi } from '@nationbox/sim';
import type { GameState } from '@nationbox/sim';
import type { FromWorker, ToWorker } from '../protocol';
import { geometryOf, snapshotOf } from './geometry';

/** The simulation runs here, off the main thread. The page only sends commands and reads snapshots. */
let state: GameState | null = null;
let speed = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let lastPost = 0;

/** Ticks per 100 ms interval at each speed (days per second: 10, 50, 200, 600). */
const TICKS_PER_STEP = [0, 1, 5, 20, 60];

const send = (m: FromWorker): void => (self as unknown as Worker).postMessage(m);

const nameOf = (id: string): string => state?.nations.find((n) => n.id === id)?.name ?? id;

function stop(): void {
  if (timer !== null) clearInterval(timer);
  timer = null;
}

function run(): void {
  stop();
  if (speed <= 0 || !state) return;
  timer = setInterval(() => {
    if (!state) return;
    const n = TICKS_PER_STEP[speed] ?? 1;
    const started = Date.now();
    for (let i = 0; i < n; i++) {
      const before = new Set(state.wars.map((w) => w.id));
      const result = stepWithAi(state, defaultContent);
      state = result.state;
      const warStarted = state.wars.find((w) => !before.has(w.id));
      const warEnded = [...before].some((id) => !state?.wars.some((w) => w.id === id));
      if (warStarted || warEnded) {
        speed = 0;
        stop();
        send({ type: 'snapshot', snapshot: snapshotOf(state) });
        send({
          type: 'autoPause',
          reason: warStarted
            ? `War: ${nameOf(warStarted.attacker)} attacks ${nameOf(warStarted.defender)}`
            : 'A war has ended',
        });
        return;
      }
      if (Date.now() - started > 80) break;
    }
    if (Date.now() - lastPost >= 100) {
      lastPost = Date.now();
      send({ type: 'snapshot', snapshot: snapshotOf(state) });
    }
  }, 100);
}

onmessage = (event: MessageEvent<ToWorker>) => {
  const m = event.data;
  try {
    if (m.type === 'generate') {
      speed = 0;
      stop();
      send({ type: 'generating' });
      state = createWorld({ seed: m.seed, nations: m.nations }, defaultContent);
      send({
        type: 'world',
        map: state.map,
        geometry: geometryOf(state),
        snapshot: snapshotOf(state),
      });
    } else if (m.type === 'speed') {
      speed = m.speed;
      run();
      if (state) send({ type: 'snapshot', snapshot: snapshotOf(state) });
    }
  } catch (e) {
    send({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
