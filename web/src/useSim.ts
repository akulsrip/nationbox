import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action, WorldMap } from '@nationbox/sim';
import type { FromWorker, InboxItem, MapGeometry, Snapshot, ToWorker } from './protocol';

/** The result of the player's last action, shown in the panel it came from. */
export interface Feedback {
  ok: boolean;
  text: string;
}

export interface SimWorld {
  map: WorldMap;
  geometry: MapGeometry;
}

/** Owns the simulation worker and mirrors its latest snapshot into React state. */
export function useSim() {
  const worker = useRef<Worker | null>(null);
  const [world, setWorld] = useState<SimWorld | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [speed, setSpeedState] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  useEffect(() => {
    const w = new Worker(new URL('./worker/simWorker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.type === 'generating') setBusy(true);
      else if (m.type === 'world') {
        setWorld({ map: m.map, geometry: m.geometry });
        setSnap(m.snapshot);
        setSpeedState(0);
        setBusy(false);
        setInbox([]);
        setFeedback(null);
      } else if (m.type === 'snapshot') setSnap(m.snapshot);
      else if (m.type === 'autoPause') {
        setSpeedState(0);
        setNotice(m.reason);
      } else if (m.type === 'inbox') {
        setInbox((old) => [...m.items.slice().reverse(), ...old].slice(0, 100));
      } else if (m.type === 'outcomes') {
        const bad = m.outcomes.find((o) => !o.ok);
        setFeedback(
          bad
            ? { ok: false, text: `Refused: ${bad.reason ?? 'not possible'}` }
            : { ok: true, text: 'Done.' },
        );
      } else if (m.type === 'error') {
        setError(m.message);
        setBusy(false);
      }
    };
    return () => {
      w.terminate();
      worker.current = null;
    };
  }, []);

  const post = (m: ToWorker): void => worker.current?.postMessage(m);
  const generate = useCallback((seed: number, nations: number) => {
    setNotice(null);
    setError(null);
    worker.current?.postMessage({ type: 'generate', seed, nations } satisfies ToWorker);
  }, []);
  const setSpeed = useCallback((speed: number) => {
    setNotice(null);
    setSpeedState(speed);
    worker.current?.postMessage({ type: 'speed', speed } satisfies ToWorker);
  }, []);
  const takeOver = useCallback((nationId: string) => {
    worker.current?.postMessage({ type: 'takeOver', nationId } satisfies ToWorker);
  }, []);
  const act = useCallback((...actions: Action[]) => {
    setFeedback(null);
    worker.current?.postMessage({ type: 'actions', actions } satisfies ToWorker);
  }, []);
  void post;

  return {
    world,
    snap,
    speed,
    busy,
    notice,
    error,
    inbox,
    feedback,
    generate,
    setSpeed,
    takeOver,
    act,
    dismissNotice: () => setNotice(null),
  };
}
