import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action, WorldMap } from '@nationbox/sim';
import { PERMANENT_ID, indexedDbStorage } from './saves/storage';
import type { SaveStorage } from './saves/storage';
import { getSettings } from './settings';
import { sounds } from './sound';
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

const defaultStorage = indexedDbStorage();

/** Owns the simulation worker and mirrors its latest snapshot into React state. */
export function useSim(storage: SaveStorage = defaultStorage) {
  const worker = useRef<Worker | null>(null);
  const [world, setWorld] = useState<SimWorld | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [speed, setSpeedState] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [loadedPlayer, setLoadedPlayer] = useState<string | null>(null);
  const [permanent, setPermanent] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [savesVersion, setSavesVersion] = useState(0);
  const storageRef = useRef(storage);
  const permanentRef = useRef(false);

  useEffect(() => {
    const w = new Worker(new URL('./worker/simWorker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.postMessage({ type: 'settings', autoPause: getSettings().autoPause } satisfies ToWorker);
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.type === 'generating') setBusy(true);
      else if (m.type === 'world') {
        setLoadedPlayer(m.playerId);
        setPermanent(m.permanent);
        permanentRef.current = m.permanent;
        setWorld({ map: m.map, geometry: m.geometry });
        setSnap(m.snapshot);
        setSpeedState(0);
        setBusy(false);
        setInbox([]);
        setFeedback(null);
      } else if (m.type === 'snapshot') {
        setSnap(m.snapshot);
        // Only the player is human in a single-player game, so any fall is theirs.
        if (m.snapshot.gameOvers.length > 0 && permanentRef.current) {
          permanentRef.current = false;
          storageRef.current
            .remove(PERMANENT_ID)
            .then(() => setSavesVersion((v) => v + 1))
            .catch(() => undefined);
        }
      } else if (m.type === 'autoPause') {
        setSpeedState(0);
        setNotice(m.reason);
        if (/declared war/.test(m.reason)) sounds.alarm();
        else sounds.chime();
      } else if (m.type === 'inbox') {
        setInbox((old) => [...m.items.slice().reverse(), ...old].slice(0, 100));
      } else if (m.type === 'outcomes') {
        const bad = m.outcomes.find((o) => !o.ok);
        setFeedback(
          bad
            ? { ok: false, text: `Refused: ${bad.reason ?? 'not possible'}` }
            : { ok: true, text: 'Done.' },
        );
      } else if (m.type === 'saveData') {
        storageRef.current
          .save(m.id, m.text)
          .then(() => {
            setSavesVersion((v) => v + 1);
            if (m.header.kind === 'manual') setSaveStatus(`Saved "${m.header.label}".`);
          })
          .catch((e: unknown) =>
            setSaveStatus(`Saving failed: ${e instanceof Error ? e.message : String(e)}`),
          );
      } else if (m.type === 'loadError') {
        setSaveStatus(m.message);
        setBusy(false);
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
  const generate = useCallback((seed: number, nations: number, startYear?: number) => {
    setNotice(null);
    setError(null);
    // Optional `?year=1995` in the page address picks the start year (testing and early start-year setting).
    const urlYear = Number(new URLSearchParams(window.location.search).get('year'));
    const year = startYear ?? urlYear;
    worker.current?.postMessage({
      type: 'generate',
      seed,
      nations,
      ...(Number.isFinite(year) && year >= 1900 ? { startYear: year } : {}),
    } satisfies ToWorker);
  }, []);
  const setSpeed = useCallback((speed: number) => {
    setNotice(null);
    setSpeedState(speed);
    worker.current?.postMessage({ type: 'speed', speed } satisfies ToWorker);
  }, []);
  const takeOver = useCallback((nationId: string, permanentGame = false) => {
    setPermanent(permanentGame);
    permanentRef.current = permanentGame;
    worker.current?.postMessage({
      type: 'takeOver',
      nationId,
      permanent: permanentGame,
    } satisfies ToWorker);
  }, []);
  const save = useCallback((id: string, label: string) => {
    setSaveStatus(null);
    worker.current?.postMessage({ type: 'save', id, label, kind: 'manual' } satisfies ToWorker);
  }, []);
  const load = useCallback((text: string) => {
    setSaveStatus(null);
    setNotice(null);
    setBusy(true);
    worker.current?.postMessage({ type: 'load', text } satisfies ToWorker);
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
    save,
    load,
    loadedPlayer,
    permanent,
    saveStatus,
    savesVersion,
    storage,
    act,
    setAutoPause: (autoPause: 'major' | 'all' | 'off') =>
      worker.current?.postMessage({ type: 'settings', autoPause } satisfies ToWorker),
    dismissNotice: () => setNotice(null),
  };
}
