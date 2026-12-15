import { createHash, randomInt, randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { WebSocket } from 'ws';
import type { Action } from '@nationbox/sim';
import { GameSession } from '@nationbox/session';
import type { Clock, FromServer, SaveHeader, ToServer, ToSession } from '@nationbox/session';

/** Letters for room codes (no I or O, which read like digits). */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function randomRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) code += CODE_LETTERS[randomInt(CODE_LETTERS.length)];
  return code;
}

/** Node's clock and timers for the session. */
export const nodeClock: Clock = {
  now: () => Date.now(),
  iso: () => new Date().toISOString(),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as NodeJS.Timeout),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
};

/**
 * A player's public id is derived from their secret session token, so a reconnect (or a host
 * restart from a save, which keeps player ids) finds the same seat without storing tokens.
 */
export function playerIdOf(token: string): string {
  return createHash('sha256').update(token).digest('hex').slice(0, 12);
}

/** Skip snapshots to a socket with this much still unsent (a slow client catches up later). */
const MAX_BUFFERED = 2 * 1024 * 1024;
/** How often a skipped snapshot is retried for a slow client. */
const RETRY_MS = 500;
/** Messages a socket may send per second; more are dropped. */
const MAX_MESSAGES_PER_SECOND = 40;
const MAX_ACTIONS_PER_MESSAGE = 50;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
const isStr = (x: unknown, max = 200): x is string => typeof x === 'string' && x.length <= max;

/** A well-formed message from a player, or null. The session and the sim check the meaning. */
export function parseMessage(m: unknown): ToSession | null {
  if (!isObj(m)) return null;
  switch (m.type) {
    case 'speed':
      return typeof m.speed === 'number' && Number.isFinite(m.speed)
        ? { type: 'speed', speed: m.speed }
        : null;
    case 'ready':
      return typeof m.ready === 'boolean' ? { type: 'ready', ready: m.ready } : null;
    case 'claim':
      return isStr(m.nationId, 40) ? { type: 'claim', nationId: m.nationId } : null;
    case 'release':
      return { type: 'release' };
    case 'save':
      return isStr(m.id, 60) && isStr(m.label, 60)
        ? { type: 'save', id: m.id, label: m.label, kind: 'manual' }
        : null;
    case 'actions':
      if (!Array.isArray(m.actions) || m.actions.length > MAX_ACTIONS_PER_MESSAGE) return null;
      if (!m.actions.every((a) => isObj(a) && isStr(a.type, 40) && isStr(a.nationId, 40))) {
        return null;
      }
      return { type: 'actions', actions: m.actions as Action[] };
    // Refused by the session with a readable error; no need to look inside.
    case 'generate':
      return { type: 'generate', seed: 0, nations: 0 };
    case 'load':
      return { type: 'load', text: '' };
    case 'takeOver':
      return { type: 'takeOver', nationId: '' };
    default:
      return null;
  }
}

export interface RoomOptions {
  code: string;
  graceMs?: number;
  countdownMs?: number;
  snapshotMs?: number;
  /** Folder for save files (autosave and the players' Save button), or null for none. */
  savesDir?: string | null;
  clock?: Clock;
  log?: (line: string) => void;
}

/** One multiplayer room: a game session plus the sockets of its players. */
export class Room {
  readonly code: string;
  readonly session: GameSession;
  private readonly sockets = new Map<string, WebSocket>();
  private readonly savesDir: string | null;
  private readonly log: (line: string) => void;
  private retry: NodeJS.Timeout | null = null;
  /** The newest snapshot a slow client had to skip, sent once its socket drains. */
  private readonly skipped = new Map<string, string>();
  /** Save writes per file, in order, so overlapping saves never interleave. */
  private readonly writes = new Map<string, Promise<void>>();
  private tmpCounter = 0;

  constructor(opts: RoomOptions) {
    this.code = opts.code;
    this.savesDir = opts.savesDir ?? null;
    this.log = opts.log ?? (() => undefined);
    this.session = new GameSession({
      mode: 'multi',
      room: opts.code,
      clock: opts.clock ?? nodeClock,
      ...(opts.graceMs !== undefined ? { graceMs: opts.graceMs } : {}),
      ...(opts.countdownMs !== undefined ? { countdownMs: opts.countdownMs } : {}),
      ...(opts.snapshotMs !== undefined ? { snapshotMs: opts.snapshotMs } : {}),
      send: (id, m) => {
        // A new world makes any snapshot held back for this player stale.
        if (m.type === 'world') this.skipped.delete(id);
        this.sendText(id, JSON.stringify(m));
      },
      sendSnapshots: (base, views) => {
        // The state is the same for everyone: serialise it once and splice in each player's view.
        const json = JSON.stringify(base);
        const head = `{"type":"snapshot","snapshot":${json.slice(0, -1)},"view":`;
        for (const { playerId, view } of views) {
          const ws = this.sockets.get(playerId);
          // A client that cannot keep up skips snapshots instead of piling them up on the host.
          const text = `${head}${JSON.stringify(view)}}}`;
          if (ws && ws.bufferedAmount > MAX_BUFFERED) {
            this.skipped.set(playerId, text);
            this.scheduleRetry();
            continue;
          }
          this.skipped.delete(playerId);
          this.sendText(playerId, text);
        }
      },
      ...(this.savesDir
        ? {
            writeSave: (id, text, h) => this.writeSave(id, text, h),
            existingSaveIds: this.existingSaveIds(),
          }
        : {}),
    });
  }

  /** Manual saves of this room already in the saves folder (they count toward the limit). */
  private existingSaveIds(): string[] {
    const prefix = `${this.code}-`;
    try {
      return readdirSync(this.savesDir as string)
        .filter((f) => f.startsWith(prefix) && f.endsWith('.json'))
        .map((f) => f.slice(prefix.length, -'.json'.length))
        .filter((id) => id !== 'autosave');
    } catch {
      return [];
    }
  }

  /**
   * A snapshot was skipped for a slow client: send that client its newest skipped snapshot once
   * its socket drains (also while paused). Only that socket is retried; the others are not touched.
   */
  private scheduleRetry(): void {
    if (this.retry) return;
    this.retry = setTimeout(() => {
      this.retry = null;
      for (const [playerId, text] of this.skipped) {
        const ws = this.sockets.get(playerId);
        if (!ws || ws.readyState !== ws.OPEN) {
          this.skipped.delete(playerId);
        } else if (ws.bufferedAmount <= MAX_BUFFERED) {
          this.skipped.delete(playerId);
          ws.send(text);
        }
      }
      if (this.skipped.size > 0) this.scheduleRetry();
    }, RETRY_MS);
  }

  /** Number of players with an open socket. */
  get connected(): number {
    return this.sockets.size;
  }

  /**
   * A socket said hello. Returns the player's id, or null when refused. A token from an earlier
   * visit gets the same seat back; a second tab with the same token replaces the first.
   */
  join(ws: WebSocket, hello: Extract<ToServer, { type: 'hello' }>): string | null {
    if (hello.room.toUpperCase() !== this.code) {
      send(ws, { type: 'rejected', reason: `No room ${hello.room} on this host.` });
      ws.close(4004, 'unknown room');
      return null;
    }
    const token =
      typeof hello.token === 'string' && /^[\w-]{16,64}$/.test(hello.token)
        ? hello.token
        : randomUUID();
    const playerId = playerIdOf(token);
    const name = typeof hello.name === 'string' ? hello.name.trim().slice(0, 24) : '';
    const old = this.sockets.get(playerId);
    if (old && old !== ws) {
      this.sockets.delete(playerId);
      old.close(4001, 'replaced by a new connection');
    }
    this.sockets.set(playerId, ws);
    // A snapshot held back for the old socket is not for this one (it gets a fresh world).
    this.skipped.delete(playerId);
    send(ws, { type: 'welcome', room: this.code, playerId, token });
    this.session.connect(playerId, name || `Player ${this.sockets.size}`);
    this.log(`${name || playerId} joined room ${this.code}`);
    let windowStart = Date.now();
    let count = 0;
    let lastComplaint = 0;
    // Tell the player why a message was dropped, at most once a second.
    const complain = (message: string): void => {
      const now = Date.now();
      if (now - lastComplaint < 1000) return;
      lastComplaint = now;
      send(ws, { type: 'error', message });
    };
    ws.on('message', (data) => {
      const now = Date.now();
      if (now - windowStart >= 1000) {
        windowStart = now;
        count = 0;
      }
      if (++count > MAX_MESSAGES_PER_SECOND) {
        complain('Too many messages: some were ignored.');
        return;
      }
      if (!this.receive(playerId, ws, data.toString()))
        complain('The host ignored a malformed message.');
    });
    ws.on('close', () => {
      if (this.sockets.get(playerId) !== ws) return;
      this.sockets.delete(playerId);
      this.session.disconnect(playerId);
      this.log(`${name || playerId} left room ${this.code}`);
    });
    return playerId;
  }

  /** Hand a message to the session. Returns false when it was malformed. */
  private receive(playerId: string, ws: WebSocket, text: string): boolean {
    if (this.sockets.get(playerId) !== ws) return true;
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return false;
    }
    const m = parseMessage(raw);
    if (m) this.session.handle(playerId, m);
    return m !== null;
  }

  private sendText(playerId: string, text: string): void {
    const ws = this.sockets.get(playerId);
    if (ws && ws.readyState === ws.OPEN) ws.send(text);
  }

  private writeSave(id: string, text: string, header: SaveHeader): void {
    const dir = this.savesDir as string;
    const safe = id.replace(/[^\w-]+/g, '_').slice(0, 60) || 'save';
    const file = join(dir, `${this.code}-${safe}.json`);
    // Write a uniquely named temporary file and rename it, so a crash never leaves half a save;
    // writes of the same file queue up so the newest one lands last.
    const tmp = `${file}.${process.pid}-${this.tmpCounter++}.tmp`;
    const write = (this.writes.get(file) ?? Promise.resolve())
      .then(() => mkdir(dir, { recursive: true }))
      .then(() => writeFile(tmp, text))
      .then(() => rename(tmp, file))
      .then(() => {
        if (header.kind === 'manual') this.log(`saved ${file}`);
      })
      .catch(async (e: unknown) => {
        this.log(`saving ${file} failed: ${String(e)}`);
        // Do not leave the temporary file behind.
        await unlink(tmp).catch(() => undefined);
      });
    this.writes.set(file, write);
    void write.then(() => {
      if (this.writes.get(file) === write) this.writes.delete(file);
    });
  }

  /** Close every socket and stop the session's timers. */
  close(): void {
    for (const ws of this.sockets.values()) ws.close(1001, 'host shutting down');
    this.sockets.clear();
    if (this.retry) clearTimeout(this.retry);
    this.skipped.clear();
    this.session.dispose();
  }
}

function send(ws: WebSocket, m: FromServer): void {
  ws.send(JSON.stringify(m));
}
