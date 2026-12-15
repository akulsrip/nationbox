import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action, WorldMap } from '@nationbox/sim';
import { PERMANENT_ID, indexedDbStorage } from './saves/storage';
import type { SaveStorage } from './saves/storage';
import { getSettings } from './settings';
import { sounds } from './sound';
import type { FromServer, InboxItem, Lobby, MapGeometry, Snapshot, ToSession } from './protocol';
import { socketTransport, workerTransport } from './transport';
import type { JoinInfo, Transport } from './transport';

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

/** Multiplayer connection state (null in single-player). */
export interface Multiplayer {
  room: string;
  /** Our player id once the host welcomed us. */
  playerId: string | null;
  lobby: Lobby | null;
  /** Set when the connection ended or the host refused us. */
  lost: string | null;
  /** The host refused us (wrong room): reconnecting would not help. */
  refused: boolean;
}

/**
 * Owns the game session's transport (a worker in this tab, or a socket to a LAN host when `join` is
 * given) and mirrors its latest snapshot into React state.
 */
export function useSim(join: JoinInfo | null = null, storage: SaveStorage = defaultStorage) {
  const worker = useRef<Transport | null>(null);
  const [multi, setMulti] = useState<Multiplayer | null>(
    join
      ? { room: join.room.toUpperCase(), playerId: null, lobby: null, lost: null, refused: false }
      : null,
  );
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
    const onMessage = (m: FromServer): void => {
      if (m.type === 'generating') setBusy(true);
      else if (m.type === 'welcome') setMulti((x) => x && { ...x, playerId: m.playerId });
      else if (m.type === 'lobby') {
        setMulti((x) => x && { ...x, lobby: m.lobby });
        setSpeedState(m.lobby.speed);
      } else if (m.type === 'rejected') {
        setMulti((x) => x && { ...x, lost: m.reason, refused: true });
      } else if (m.type === 'saveStatus') setSaveStatus(m.text);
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
    const t = join
      ? socketTransport(join, {
          message: onMessage,
          closed: (reason) => setMulti((x) => x && { ...x, lost: x.lost ?? reason }),
        })
      : workerTransport({ message: onMessage });
    worker.current = t;
    if (!join) t.post({ type: 'settings', autoPause: getSettings().autoPause });
    return () => {
      t.close();
      worker.current = null;
    };
    // The transport lives as long as the page (a new room means a new page load).
  }, []);

  const post = useCallback((m: ToSession): void => worker.current?.post(m), []);
  const generate = useCallback((seed: number, nations: number, startYear?: number) => {
    setNotice(null);
    setError(null);
    // Optional `?year=1995` in the page address picks the start year (testing and early start-year setting).
    const urlYear = Number(new URLSearchParams(window.location.search).get('year'));
    const year = startYear ?? urlYear;
    post({
      type: 'generate',
      seed,
      nations,
      ...(Number.isFinite(year) && year >= 1900 ? { startYear: year } : {}),
    });
  }, []);
  const setSpeed = useCallback((speed: number) => {
    setNotice(null);
    // In multiplayer the host answers with the effective speed (lowest asked for, or paused).
    if (!join) setSpeedState(speed);
    post({ type: 'speed', speed });
  }, []);
  const takeOver = useCallback((nationId: string, permanentGame = false) => {
    setPermanent(permanentGame);
    permanentRef.current = permanentGame;
    post({
      type: 'takeOver',
      nationId,
      permanent: permanentGame,
    });
  }, []);
  const save = useCallback((id: string, label: string) => {
    setSaveStatus(null);
    post({ type: 'save', id, label, kind: 'manual' });
  }, []);
  const load = useCallback((text: string) => {
    setSaveStatus(null);
    setNotice(null);
    setBusy(true);
    post({ type: 'load', text });
  }, []);
  const act = useCallback((...actions: Action[]) => {
    setFeedback(null);
    post({ type: 'actions', actions });
  }, []);
  const claim = useCallback((nationId: string) => {
    setError(null);
    post({ type: 'claim', nationId });
  }, []);
  const release = useCallback(() => post({ type: 'release' }), []);
  const ready = useCallback((on: boolean) => post({ type: 'ready', ready: on }), []);

  return {
    multi,
    claim,
    release,
    ready,
    dismissError: () => setError(null),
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
    // Multiplayer never auto-pauses, and the host does not take this message.
    setAutoPause: (autoPause: 'major' | 'all' | 'off') => {
      if (!join) post({ type: 'settings', autoPause });
    },
    dismissNotice: () => setNotice(null),
  };
}
