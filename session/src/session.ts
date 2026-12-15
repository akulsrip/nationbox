import {
  OPPOSITION_ACTIONS,
  DAYS_PER_TICK,
  applyActions,
  createWorld,
  gameOverOf,
  defaultContent,
  formatDate,
  stepWithAi,
  takeControl,
} from '@nationbox/sim';
import type { Action, ActionOutcome, Content, GameOver, GameState } from '@nationbox/sim';
import type { Clock } from './clock';
import { inboxFor } from './inbox';
import type {
  FromSession,
  InboxItem,
  Lobby,
  LobbyPlayer,
  MapGeometry,
  PlayerView,
  Snapshot,
  ToSession,
} from './protocol';
import { packSave, unpackSave } from './saveFile';
import type { SaveHeader, SavedRoom } from './saveFile';
import { geometryOf, playerView, snapshotOf } from './snapshot';

/** Game days per real second at each speed (a year takes about 6 minutes, 2 minutes, 52 s, 24 s and 12 s). */
export const DAYS_PER_SECOND = [0, 1, 3, 7, 15, 30];
/** The fastest speed. */
export const MAX_SPEED = DAYS_PER_SECOND.length - 1;
/** A beat stops early when its ticks have taken this long (keeps the page or host responsive). */
const BEAT_BUDGET_MS = 80;
const BEAT_MS = 100;

export type AutoPauseMode = 'major' | 'all' | 'off';

export interface SessionOptions {
  /** `single`: one local player, auto-pause and browser saves. `multi`: the LAN host's rules. */
  mode: 'single' | 'multi';
  clock: Clock;
  /** Game days per real second at each speed (index = speed); the default ladder is `DAYS_PER_SECOND`. Tests use faster ones. */
  daysPerSecond?: readonly number[];
  /** Deliver a message to one player. */
  send: (playerId: string, message: FromSession) => void;
  /**
   * Multiplayer: deliver a snapshot to several players at once. `base` is shared, only the view
   * differs, so the host can serialise the big part once. Falls back to `send` per player.
   */
  sendSnapshots?: (
    base: Omit<Snapshot, 'view'>,
    views: { playerId: string; view: PlayerView | null }[],
  ) => void;
  /** Multiplayer: write a save file on the host (autosaves and the players' Save button). */
  writeSave?: (id: string, text: string, header: SaveHeader) => void;
  /** Multiplayer: ids of manual saves already on the host (they count toward the limit). */
  existingSaveIds?: readonly string[];
  /** Multiplayer room code (shown in the lobby and kept in saves). */
  room?: string;
  /** Multiplayer: how long a disconnected player's nation waits before the AI takes over. */
  graceMs?: number;
  /** Multiplayer: the countdown once every connected player is ready. */
  countdownMs?: number;
  /** Multiplayer: the least time between snapshots (single-player always uses 100 ms). */
  snapshotMs?: number;
  content?: Content;
}

interface Player {
  id: string;
  name: string;
  nationId: string | null;
  connected: boolean;
  ready: boolean;
  speed: number;
  /** The session handed the nation to the AI after a disconnect and owes it back. */
  aiCovering: boolean;
  fallen: GameOver | null;
  graceTimer: unknown;
}

/** The id of the one player of a single-player session. */
export const LOCAL_PLAYER = 'local';

const clampSpeed = (s: number): number => Math.min(MAX_SPEED, Math.max(1, Math.round(s) || 1));

/**
 * Who runs a nation: a human playing it, the AI covering for its absent human (multiplayer; the sim
 * still treats the leader as the player's), or the AI outright.
 */
type Control = 'human' | 'cover' | 'ai';

/** A copy of the state with one nation's control changed. */
function withControl(state: GameState, nationId: string, control: Control): GameState {
  const base = control === 'human' ? takeControl(state, nationId) : state;
  return {
    ...base,
    nations: base.nations.map((n) =>
      n.id === nationId
        ? { ...n, aiControlled: control !== 'human', aiCover: control === 'cover' }
        : n,
    ),
  };
}

/** A copy of the state without the opposition a player led in this nation. */
function withoutOpposition(state: GameState, nationId: string): GameState {
  if (!state.oppositions.some((o) => o.nationId === nationId)) return state;
  return { ...state, oppositions: state.oppositions.filter((o) => o.nationId !== nationId) };
}

/** Nations no seat holds go to the AI (a loaded game may have had other human rulers). */
function orphansToAi(state: GameState, held: ReadonlySet<string>): GameState {
  let s = state;
  for (const n of state.nations) {
    if (held.has(n.id)) continue;
    if (!n.aiControlled || n.aiCover) s = withControl(s, n.id, 'ai');
    s = withoutOpposition(s, n.id);
  }
  return s;
}

/** Least time between snapshots that player messages trigger (multiplayer). */
const MIN_POST_MS = 100;
/** Most distinct manual save files players can create on the host. */
const MAX_HOST_SAVES = 20;

/**
 * One running game and its players, free of any environment: the clock, timers and message delivery
 * are injected. The web worker runs one in single-player mode; the LAN host runs one per room in
 * multiplayer mode. Owns the run loop, the per-player inbox, auto-pause (single-player), autosave,
 * and in multiplayer the pause/ready/countdown rule, the lowest-speed rule, nation claims and the
 * AI covering for disconnected players.
 */
export class GameSession {
  readonly mode: 'single' | 'multi';
  private readonly clock: Clock;
  private readonly content: Content;
  private readonly opts: SessionOptions;
  private state: GameState | null = null;
  private geometry: { map: GameState['map']; geometry: MapGeometry } | null = null;
  private readonly players = new Map<string, Player>();
  private timer: unknown = null;
  /** Fractions of a tick carried from beat to beat (the slow speeds are under one tick a beat). */
  private tickDebt = 0;
  private lastPost = 0;
  private lastAutosaveYear: number | null = null;
  private lastAutosaveAt = -1e12;
  // Single-player
  private speedSingle = 0;
  private autoPauseMode: AutoPauseMode = 'major';
  private permanent = false;
  // Multiplayer
  private paused = true;
  private started = false;
  private countdown: unknown = null;
  private countdownEndsAt = 0;
  private postTimer: unknown = null;
  private readonly saveIds = new Set<string>();

  constructor(opts: SessionOptions) {
    this.opts = opts;
    this.mode = opts.mode;
    this.clock = opts.clock;
    this.content = opts.content ?? defaultContent;
    if (this.mode === 'single') this.addPlayer(LOCAL_PLAYER, 'You').connected = true;
    for (const id of opts.existingSaveIds ?? []) this.saveIds.add(id);
  }

  get graceMs(): number {
    return this.opts.graceMs ?? 60_000;
  }

  /** The running game (read only; for tests and the host). */
  get current(): GameState | null {
    return this.state;
  }

  /** The speed the clock runs at now (0 when paused). */
  get speed(): number {
    if (this.mode === 'single') return this.speedSingle;
    if (this.paused) return 0;
    const asked = [...this.players.values()].filter((p) => p.connected).map((p) => p.speed);
    return asked.length > 0 ? Math.min(...asked) : 0;
  }

  /** The lobby as one player sees it. */
  lobbyFor(playerId: string): Lobby {
    return {
      room: this.opts.room ?? '',
      you: playerId,
      players: [...this.players.values()].map((p): LobbyPlayer => ({
        id: p.id,
        name: p.name,
        nationId: p.nationId,
        connected: p.connected,
        ready: p.ready,
        speed: p.speed,
        aiCovering: p.aiCovering,
        fallen: p.fallen,
      })),
      started: this.started,
      speed: this.speed,
      countdownMs:
        this.countdown !== null ? Math.max(0, this.countdownEndsAt - this.clock.now()) : null,
      graceMs: this.graceMs,
    };
  }

  // ---------------------------------------------------------------- host-side world management

  /** Start a fresh world (single-player via the `generate` message, the host directly). */
  generate(seed: number, nations: number, startYear?: number): void {
    this.stop();
    this.speedSingle = 0;
    this.paused = true;
    this.started = false;
    this.cancelCountdown();
    this.permanent = false;
    this.lastAutosaveYear = null;
    for (const p of this.players.values()) {
      p.nationId = null;
      p.fallen = null;
      p.ready = false;
      p.aiCovering = false;
    }
    this.sendAll({ type: 'generating' });
    this.state = createWorld(
      { seed, nations, ...(startYear ? { startDate: `${startYear}-01-01` } : {}) },
      this.content,
    );
    this.sendWorldToAll();
  }

  /**
   * Replace the game with a save file's. Multiplayer saves bring their seats back: players who
   * reconnect with the same id get their nation again. Throws a readable error for a bad save.
   */
  load(text: string): SaveHeader {
    const loaded = unpackSave(text);
    this.stop();
    this.cancelCountdown();
    this.speedSingle = 0;
    this.paused = true;
    this.state = loaded.state;
    this.lastAutosaveYear = this.state.date.year;
    if (this.mode === 'single') {
      const me = this.local();
      me.nationId = loaded.header.nationId;
      // A save made while watching after a fall stays a fallen game.
      me.fallen = gameOverOf(this.state, me.nationId);
      this.permanent = loaded.header.mode === 'permanent';
      // A host save opened in the browser: the other players' nations go to the AI.
      this.state = orphansToAi(this.state, new Set([me.nationId]));
    } else {
      this.permanent = false;
      this.started = true;
      for (const seat of loaded.header.multiplayer?.players ?? []) {
        const p = this.players.get(seat.id) ?? this.addPlayer(seat.id, seat.name);
        p.nationId = seat.nationId;
        p.fallen = null;
        p.ready = false;
        // Saved while the AI was covering: the player gets the nation back when they return.
        const n = this.state.nations.find((x) => x.id === seat.nationId);
        p.aiCovering = !!n?.aiCover;
      }
      const held = new Set<string>();
      for (const p of this.players.values()) if (p.nationId) held.add(p.nationId);
      // Nations nobody holds (a single-player save, a seat lost) are the AI's from now on.
      this.state = orphansToAi(this.state, held);
      // Seats whose player is not here yet get the usual grace period before the AI covers them.
      for (const p of this.players.values()) if (!p.connected) this.startGrace(p);
    }
    this.sendWorldToAll();
    this.broadcastLobby();
    return loaded.header;
  }

  // ---------------------------------------------------------------- multiplayer connections

  /** A player (re)connects. Unknown ids get a new seat without a nation. */
  connect(playerId: string, name: string): void {
    const p = this.players.get(playerId) ?? this.addPlayer(playerId, name);
    p.name = name || p.name;
    p.connected = true;
    p.ready = false;
    this.clock.clearTimeout(p.graceTimer);
    p.graceTimer = null;
    const n = this.state && p.nationId ? this.state.nations.find((x) => x.id === p.nationId) : null;
    if (p.aiCovering && this.state && p.nationId && n?.aiCover) {
      // The player gets their nation back from the AI. (Had they fallen or been voted out while
      // away, the beat already handled it and the nation is no longer only covered.)
      this.state = withControl(this.state, p.nationId, 'human');
    }
    p.aiCovering = false;
    if (this.state) this.sendWorld(p);
    this.checkCountdown();
    this.syncTimer();
    this.broadcastLobby();
  }

  /** A player's connection closed. Their nation runs untouched for the grace period, then the AI takes over. */
  disconnect(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p || !p.connected) return;
    p.connected = false;
    p.ready = false;
    this.startGrace(p);
    // Nobody left to play: stop the clock rather than run the world unattended.
    if (![...this.players.values()].some((x) => x.connected)) this.pause();
    this.checkCountdown();
    this.syncTimer();
    this.broadcastLobby();
  }

  /** Stop all timers (the host is shutting down). */
  dispose(): void {
    this.stop();
    this.clock.clearTimeout(this.postTimer);
    this.postTimer = null;
    this.cancelCountdown();
    for (const p of this.players.values()) this.clock.clearTimeout(p.graceTimer);
  }

  // ---------------------------------------------------------------- messages

  handle(playerId: string, m: ToSession): void {
    const p = this.players.get(playerId);
    if (!p) return;
    try {
      if (this.mode === 'single') this.handleSingle(p, m);
      else this.handleMulti(p, m);
    } catch (e) {
      this.opts.send(p.id, { type: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }

  private handleSingle(p: Player, m: ToSession): void {
    switch (m.type) {
      case 'settings':
        this.autoPauseMode = m.autoPause;
        return;
      case 'generate':
        this.generate(m.seed, m.nations, m.startYear);
        return;
      case 'speed':
        this.speedSingle = m.speed;
        // Pausing is a natural moment to write the autosave (at most every few seconds).
        if (m.speed === 0 && p.nationId && this.clock.now() - this.lastAutosaveAt > 3000) {
          this.autosave();
        }
        this.syncTimer();
        this.post();
        return;
      case 'takeOver':
        if (!this.state) return;
        p.nationId = m.nationId;
        p.fallen = null;
        this.permanent = m.permanent === true;
        this.lastAutosaveYear = this.state.date.year;
        this.state = takeControl(this.state, m.nationId);
        this.post();
        return;
      case 'save':
        this.opts.send(p.id, this.buildSave(m.id, m.label, m.kind));
        return;
      case 'load':
        try {
          this.load(m.text);
        } catch (e) {
          this.opts.send(p.id, {
            type: 'loadError',
            message: e instanceof Error ? e.message : String(e),
          });
        }
        return;
      case 'actions':
        this.applyFor(p, m.actions, false);
        return;
      default:
        return;
    }
  }

  private handleMulti(p: Player, m: ToSession): void {
    switch (m.type) {
      case 'speed':
        if (m.speed <= 0) this.pause(true);
        else p.speed = clampSpeed(m.speed);
        this.syncTimer();
        this.broadcastLobby();
        this.requestPost();
        return;
      case 'ready':
        p.ready = m.ready && this.paused;
        this.checkCountdown();
        this.broadcastLobby();
        return;
      case 'claim':
        this.claim(p, m.nationId);
        return;
      case 'release':
        this.release(p);
        this.broadcastLobby();
        this.requestPost();
        return;
      case 'save': {
        if (!this.opts.writeSave) throw new Error('This host does not keep save files.');
        // Players name files on the host: keep the names safe and their number bounded.
        const id = `${m.id}`.replace(/[^\w-]+/g, '_').slice(0, 40) || 'save';
        if (!this.saveIds.has(id) && this.saveIds.size >= MAX_HOST_SAVES) {
          throw new Error(`The host keeps at most ${MAX_HOST_SAVES} saves; overwrite one.`);
        }
        this.saveIds.add(id);
        const label = `${m.label}`.slice(0, 60);
        const save = this.buildSave(id === 'autosave' ? 'manual-autosave' : id, label, 'manual');
        if (save.type !== 'saveData') return;
        this.opts.writeSave(save.id, save.text, save.header);
        this.sendAll({ type: 'saveStatus', text: `${p.name} saved "${label}" on the host.` });
        return;
      }
      case 'actions':
        this.applyFor(p, m.actions, true);
        return;
      case 'generate':
      case 'load':
      case 'takeOver':
        throw new Error('The host decides the world in a multiplayer game.');
      case 'settings':
        // Auto-pause is off in multiplayer; the setting only applies to single-player games.
        return;
    }
  }

  private applyFor(p: Player, actions: readonly Action[], report: boolean): void {
    if (!this.state || !p.nationId || p.fallen) {
      // Always answer, so the page can show why nothing happened.
      const reason = p.fallen ? 'your rule is over' : 'you hold no nation';
      if (actions.length > 0) {
        this.opts.send(p.id, {
          type: 'outcomes',
          outcomes: actions.map((action) => ({ action, ok: false, reason })),
        });
      }
      return;
    }
    // Only the player's own nation can be commanded; in opposition (the nation is the AI's) only
    // the opposition's own actions.
    const ruled = this.state.nations.find((n) => n.id === p.nationId);
    const allowed = (a: Action): string | null => {
      if (a.nationId !== p.nationId) return 'not your nation';
      if (
        report &&
        ruled?.aiControlled &&
        !(OPPOSITION_ACTIONS as readonly string[]).includes(a.type)
      ) {
        return 'you are in opposition';
      }
      return null;
    };
    const mine = actions.filter((a) => allowed(a) === null);
    const foreign: ActionOutcome[] = report
      ? actions.flatMap((action) => {
          const reason = allowed(action);
          return reason ? [{ action, ok: false, reason }] : [];
        })
      : [];
    const prev = this.state;
    const result = applyActions(prev, mine, this.content);
    this.state = result.state;
    this.opts.send(p.id, { type: 'outcomes', outcomes: [...result.outcomes, ...foreign] });
    if (this.mode === 'multi') {
      // One player's action can touch the others (a declaration of war, an assassination): they hear
      // of it now, since the next tick will not see it as new.
      let lobbyChanged = false;
      for (const other of this.players.values()) {
        if (!other.connected && !other.nationId) continue;
        const news = inboxFor(prev, this.state, [], other.nationId, this.content);
        if (news.items.length > 0 && other.connected) {
          this.opts.send(other.id, { type: 'inbox', items: news.items });
        }
        if (news.fell) lobbyChanged = this.fall(other) || lobbyChanged;
      }
      if (lobbyChanged) this.broadcastLobby();
      this.requestPost();
      return;
    }
    this.post();
  }

  // ---------------------------------------------------------------- multiplayer rules

  private claim(p: Player, nationId: string): void {
    if (!this.state) return;
    const nation = this.state.nations.find((n) => n.id === nationId);
    if (!nation || nation.defunct) throw new Error(`No nation ${nationId}.`);
    const holder = [...this.players.values()].find((x) => x.nationId === nationId);
    if (holder && holder !== p) throw new Error(`${nation.name} is held by ${holder.name}.`);
    if (holder === p) return;
    if (p.nationId && this.started && !p.fallen) {
      throw new Error('Release your nation first (or keep playing it).');
    }
    if (!nation.aiControlled || nation.aiCover) {
      throw new Error(`${nation.name} is not run by the AI.`);
    }
    this.release(p);
    p.nationId = nationId;
    p.fallen = null;
    this.state = withControl(this.state, nationId, 'human');
    this.broadcastLobby();
    this.requestPost();
  }

  /** The player gives up their nation: the AI runs it, and an opposition they led ends. */
  private release(p: Player): void {
    if (this.state && p.nationId) {
      this.state = withoutOpposition(withControl(this.state, p.nationId, 'ai'), p.nationId);
    }
    p.nationId = null;
    p.aiCovering = false;
  }

  private startGrace(p: Player): void {
    this.clock.clearTimeout(p.graceTimer);
    p.graceTimer = this.clock.setTimeout(() => {
      p.graceTimer = null;
      if (p.connected || !this.state || !p.nationId) return;
      const n = this.state.nations.find((x) => x.id === p.nationId);
      // In opposition the nation is already the AI's; there is nothing to cover.
      if (!n || n.aiControlled) return;
      this.state = withControl(this.state, p.nationId, 'cover');
      p.aiCovering = true;
      this.broadcastLobby();
    }, this.graceMs);
  }

  /** Anyone can pause; it clears everyone's ready flag and cancels a countdown. */
  private pause(byPlayer = false): void {
    const wasRunning = !this.paused;
    this.paused = true;
    this.cancelCountdown();
    for (const p of this.players.values()) p.ready = false;
    if (wasRunning && byPlayer && this.clock.now() - this.lastAutosaveAt > 3000) this.autosave();
  }

  private checkCountdown(): void {
    if (this.mode !== 'multi') return;
    const here = [...this.players.values()].filter((p) => p.connected);
    const allReady = this.paused && here.length > 0 && here.every((p) => p.ready);
    if (!allReady) {
      this.cancelCountdown();
      return;
    }
    if (this.countdown !== null) return;
    const ms = this.opts.countdownMs ?? 10_000;
    this.countdownEndsAt = this.clock.now() + ms;
    this.countdown = this.clock.setTimeout(() => {
      this.countdown = null;
      this.paused = false;
      this.started = true;
      for (const p of this.players.values()) p.ready = false;
      this.syncTimer();
      this.broadcastLobby();
    }, ms);
  }

  private cancelCountdown(): void {
    if (this.countdown === null) return;
    this.clock.clearTimeout(this.countdown);
    this.countdown = null;
  }

  // ---------------------------------------------------------------- run loop

  private stop(): void {
    if (this.timer !== null) this.clock.clearInterval(this.timer);
    this.timer = null;
  }

  /** Keep the beat timer running exactly while the effective speed is above zero. */
  private syncTimer(): void {
    const running = this.state !== null && this.speed > 0;
    if (!running) this.stop();
    else if (this.timer === null) this.timer = this.clock.setInterval(() => this.beat(), BEAT_MS);
  }

  /** One 100 ms beat: a few ticks, inbox per player, auto-pause, autosave, snapshots. */
  private beat(): void {
    if (!this.state) return;
    const speed = this.speed;
    if (speed <= 0) return;
    const daysPerTick = DAYS_PER_TICK[this.state.config.tickLength];
    this.tickDebt +=
      (((this.opts.daysPerSecond ?? DAYS_PER_SECOND)[speed] ?? 1) * (BEAT_MS / 1000)) / daysPerTick;
    const n = Math.floor(this.tickDebt + 1e-9);
    this.tickDebt -= n;
    const started = this.clock.now();
    const inboxes = new Map<string, InboxItem[]>();
    let pauseReason: string | null = null;
    let lobbyChanged = false;
    let slowDown = false;
    for (let i = 0; i < n; i++) {
      const prev = this.state;
      const result = stepWithAi(prev, this.content);
      this.state = result.state;
      for (const p of this.players.values()) {
        if (!p.connected && !p.nationId) continue;
        // After a fall the player only watches: wars, not the events of their former nation.
        const watched = p.fallen ? null : p.nationId;
        const news = inboxFor(prev, this.state, result.events, watched, this.content);
        if (news.items.length > 0) {
          const list = inboxes.get(p.id) ?? [];
          list.push(...news.items);
          inboxes.set(p.id, list);
        }
        if (news.fell) lobbyChanged = this.fall(p) || lobbyChanged;
        if (this.mode === 'multi' && news.pauseReason && !p.fallen && p.nationId) slowDown = true;
        if (this.mode === 'single') {
          let reason = news.pauseReason;
          if (this.autoPauseMode === 'off' && !news.fell) reason = null;
          else if (this.autoPauseMode === 'all' && !reason && news.items.length > 0) {
            reason = (news.items[news.items.length - 1] as InboxItem).text;
          }
          pauseReason = pauseReason ?? reason;
        }
      }
      if (pauseReason) break;
      if (this.clock.now() - started > BEAT_BUDGET_MS) break;
    }
    // Multiplayer never auto-pauses: a major event for any human drops everyone to the slowest speed.
    if (slowDown) {
      for (const p of this.players.values()) p.speed = 1;
      lobbyChanged = true;
    }
    // An absent player's nation can become theirs to run again (an election won in opposition):
    // it gets the grace period and then the AI's cover like any other absent ruler.
    for (const p of this.players.values()) {
      if (p.connected || !p.nationId) continue;
      const n = this.state.nations.find((x) => x.id === p.nationId);
      // The sim may have ended the cover (voted out while away): follow the state.
      const covering = !!n?.aiCover;
      if (covering !== p.aiCovering) {
        p.aiCovering = covering;
        lobbyChanged = true;
      }
      if (n && !n.aiControlled && p.graceTimer === null) this.startGrace(p);
    }
    for (const [id, items] of inboxes) {
      if (this.players.get(id)?.connected) this.opts.send(id, { type: 'inbox', items });
    }
    if (pauseReason) {
      this.speedSingle = 0;
      this.stop();
      this.autosave();
      this.post();
      this.opts.send(LOCAL_PLAYER, { type: 'autoPause', reason: pauseReason });
      return;
    }
    if (this.state.date.year !== this.lastAutosaveYear && this.hasSaveTarget()) this.autosave();
    const every = this.mode === 'single' ? 100 : (this.opts.snapshotMs ?? 200);
    if (this.clock.now() - this.lastPost >= every) this.post();
    if (lobbyChanged) this.broadcastLobby();
  }

  /** The player's rule ended. Single-player keeps the seat (the page shows game over); multiplayer frees it. */
  private fall(p: Player): boolean {
    if (!this.state || !p.nationId) return false;
    p.fallen = gameOverOf(this.state, p.nationId);
    if (this.mode === 'single') return false;
    const n = this.state.nations.find((x) => x.id === p.nationId);
    if (n && (!n.aiControlled || n.aiCover)) this.state = withControl(this.state, p.nationId, 'ai');
    p.nationId = null;
    p.aiCovering = false;
    return true;
  }

  // ---------------------------------------------------------------- output

  /** Multiplayer: a snapshot soon, at most every MIN_POST_MS however many messages arrive. */
  private requestPost(): void {
    if (this.mode === 'single') {
      this.post();
      return;
    }
    if (this.postTimer !== null) return;
    const wait = MIN_POST_MS - (this.clock.now() - this.lastPost);
    if (wait <= 0) {
      this.post();
      return;
    }
    this.postTimer = this.clock.setTimeout(() => {
      this.postTimer = null;
      this.post();
    }, wait);
  }

  private post(): void {
    if (!this.state) return;
    this.lastPost = this.clock.now();
    const targets = [...this.players.values()].filter((p) => p.connected);
    if (this.mode === 'multi' && this.opts.sendSnapshots) {
      const base = snapshotOf(this.state);
      const { view, ...rest } = base;
      void view;
      this.opts.sendSnapshots(
        rest,
        targets.map((p) => ({ playerId: p.id, view: this.viewOf(p) })),
      );
      return;
    }
    for (const p of targets) {
      this.opts.send(p.id, { type: 'snapshot', snapshot: snapshotOf(this.state, this.viewOf(p)) });
    }
  }

  private viewOf(p: Player): PlayerView | null {
    return this.state && p.nationId ? playerView(this.state, p.nationId, this.content) : null;
  }

  private geometryFor(state: GameState): MapGeometry {
    if (this.geometry?.map !== state.map) {
      this.geometry = { map: state.map, geometry: geometryOf(state) };
    }
    return this.geometry.geometry;
  }

  private sendWorld(p: Player): void {
    if (!this.state || !p.connected) return;
    this.opts.send(p.id, {
      type: 'world',
      map: this.state.map,
      geometry: this.geometryFor(this.state),
      snapshot: snapshotOf(this.state, this.viewOf(p)),
      playerId: p.nationId,
      permanent: this.permanent,
    });
  }

  private sendWorldToAll(): void {
    for (const p of this.players.values()) this.sendWorld(p);
  }

  private sendAll(m: FromSession): void {
    for (const p of this.players.values()) if (p.connected) this.opts.send(p.id, m);
  }

  private broadcastLobby(): void {
    if (this.mode !== 'multi') return;
    for (const p of this.players.values()) {
      if (p.connected) this.opts.send(p.id, { type: 'lobby', lobby: this.lobbyFor(p.id) });
    }
  }

  // ---------------------------------------------------------------- saves

  private hasSaveTarget(): boolean {
    return this.mode === 'single' ? this.local().nationId !== null : !!this.opts.writeSave;
  }

  private autosave(): void {
    if (!this.state || !this.hasSaveTarget()) return;
    // A permanent game that has ended is deleted by the page, not saved again.
    if (this.mode === 'single' && this.permanent && this.local().fallen) return;
    this.lastAutosaveAt = this.clock.now();
    this.lastAutosaveYear = this.state.date.year;
    if (this.mode === 'single') {
      this.opts.send(
        LOCAL_PLAYER,
        this.buildSave(
          this.permanent ? 'permanent' : 'autosave',
          this.permanent ? 'Permanent game' : 'Autosave',
          'autosave',
        ),
      );
    } else {
      const save = this.buildSave('autosave', 'Autosave', 'autosave');
      if (save.type === 'saveData') this.opts.writeSave?.(save.id, save.text, save.header);
    }
  }

  private buildSave(id: string, label: string, kind: 'manual' | 'autosave'): FromSession {
    const state = this.state;
    if (!state) throw new Error('There is no game to save yet.');
    if (this.mode === 'single') {
      const nationId = this.local().nationId;
      if (!nationId) throw new Error('There is no game to save yet.');
      const nation = state.nations.find((n) => n.id === nationId);
      const header: SaveHeader = {
        format: 'nationbox-save',
        version: 1,
        label,
        savedAt: this.clock.iso(),
        mode: this.permanent ? 'permanent' : 'regular',
        kind,
        nationId,
        nation: nation?.name ?? nationId,
        date: formatDate(state.date),
      };
      return { type: 'saveData', id, text: packSave(header, state), header };
    }
    const room: SavedRoom = {
      room: this.opts.room ?? '',
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        nationId: p.nationId,
      })),
    };
    const header: SaveHeader = {
      format: 'nationbox-save',
      version: 1,
      label,
      savedAt: this.clock.iso(),
      mode: 'regular',
      kind,
      nationId: '',
      nation: `Multiplayer (${room.players.length} players)`,
      date: formatDate(state.date),
      multiplayer: room,
    };
    return { type: 'saveData', id, text: packSave(header, state), header };
  }

  // ---------------------------------------------------------------- helpers

  private local(): Player {
    return this.players.get(LOCAL_PLAYER) as Player;
  }

  private addPlayer(id: string, name: string): Player {
    const p: Player = {
      id,
      name,
      nationId: null,
      connected: false,
      ready: false,
      speed: 2,
      aiCovering: false,
      fallen: null,
      graceTimer: null,
    };
    this.players.set(id, p);
    return p;
  }
}
