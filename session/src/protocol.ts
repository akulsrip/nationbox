import type { SaveHeader } from './saveFile';
import type {
  Action,
  ActionOutcome,
  BranchId,
  CasusBelli,
  DecisionRecord,
  GameOver,
  GameState,
  Pt,
  WorldMap,
} from '@nationbox/sim';

/** What the player could do right now, worked out in the worker where the full state lives. */
export interface PlayerView {
  nationId: string;
  /** Per neighbour (shared border, strait or sea route): can war be declared, and at what cost. */
  neighbours: {
    id: string;
    /** Why war cannot be declared, or null. */
    cannotDeclare: string | null;
    declareCost: number;
    casusBelli: CasusBelli;
    /** The highest tension at which this neighbour would still accept a trade deal. */
    dealMaxTension: number;
  }[];
  /** Per war of the player: would the enemy accept peace now, and which enemy provinces can be aimed at. */
  wars: {
    id: string;
    score: number;
    peaceAcceptable: boolean;
    objectives: number[];
    /** Annexing the enemy as peace terms: its political capital cost and why not yet (or null). */
    annex: { cost: number; why: string | null };
  }[];
  /** Per puppet of the player: the political capital cost of absorbing it. */
  puppets: { id: string; cost: number }[];
  /** Per research branch: the next tech (null when the branch is finished). */
  research: { branch: BranchId; next: string | null; cost: number; progress: number }[];
}

/** Everything in the game state except the static map, which is sent once with the world. */
export type Snapshot = Omit<GameState, 'map'> & { view: PlayerView | null };

/** A line in the player's inbox. Major items also pause the clock. */
export interface InboxItem {
  date: string;
  text: string;
  major: boolean;
}

/** Closed province outlines and the borders between provinces, in cell coordinates. */
export interface MapGeometry {
  /** Per province: loops of smoothed points. */
  provinceLoops: Pt[][][];
  /** Smoothed border lines between provinces (open or closed) and the coast. */
  borders: { pts: Pt[]; closed: boolean; coast: boolean; inside: number; outside: number }[];
}

/** Commands from a player to the game session (the web worker or the LAN host). */
export type ToSession =
  | { type: 'generate'; seed: number; nations: number; startYear?: number }
  /** Auto-pause mode (see settings). Single-player only. */
  | { type: 'settings'; autoPause: 'major' | 'all' | 'off' }
  /**
   * speed 0 pauses; 1 to 5 run faster and faster (1, 3, 7, 15 and 30 days a second). In multiplayer anyone can pause, and a speed above
   * 0 is the speed this player asks for (the game runs at the lowest one asked for).
   */
  | { type: 'speed'; speed: number }
  /** Hand a nation to the player: the AI stops deciding for it. Single-player only. */
  | { type: 'takeOver'; nationId: string; permanent?: boolean }
  /** Build a save file of the running game and send it back as `saveData` (host-side file in multiplayer). */
  | { type: 'save'; id: string; label: string; kind: SaveHeader['kind'] }
  /** Replace the running game with the one in a save file. Single-player only. */
  | { type: 'load'; text: string }
  /** Player actions, applied at once (also while paused). */
  | { type: 'actions'; actions: Action[] }
  /** Multiplayer: ready to (re)start the clock. When every connected player is ready, a countdown runs. */
  | { type: 'ready'; ready: boolean }
  /** Multiplayer: take a nation nobody else holds (in the lobby, or when you have none). */
  | { type: 'claim'; nationId: string }
  /** Multiplayer: give your nation back to the AI and watch. */
  | { type: 'release' };

/** One player as everyone in the room sees them. */
export interface LobbyPlayer {
  id: string;
  name: string;
  /** The nation the player holds (rules, or shadows in opposition), or null for a spectator. */
  nationId: string | null;
  connected: boolean;
  ready: boolean;
  /** The speed this player asks for (1 to 5). */
  speed: number;
  /** Disconnected for longer than the grace period: the AI runs the nation until they return. */
  aiCovering: boolean;
  /** The player's rule ended in a coup or assassination (they now spectate or pick another nation). */
  fallen: GameOver | null;
}

/** The multiplayer room: players, readiness and the shared clock. */
export interface Lobby {
  room: string;
  /** The id of the player receiving this message. */
  you: string;
  players: LobbyPlayer[];
  /** The clock has run at least once (before that the room is a lobby). */
  started: boolean;
  /** Effective speed: 0 when paused, else the lowest speed asked for. */
  speed: number;
  /** Milliseconds left on the start countdown, or null when none is running. */
  countdownMs: number | null;
  /** How long a disconnected player's nation waits before the AI takes over. */
  graceMs: number;
}

/** Messages from the game session to one player. */
export type FromSession =
  | { type: 'generating' }
  | {
      type: 'world';
      map: WorldMap;
      geometry: MapGeometry;
      snapshot: Snapshot;
      /** Set when a saved game was loaded: the nation the player rules. */
      playerId: string | null;
      permanent: boolean;
    }
  | { type: 'saveData'; id: string; text: string; header: SaveHeader }
  | { type: 'loadError'; message: string }
  /** A line for the save panel (multiplayer: the host wrote a save file). */
  | { type: 'saveStatus'; text: string }
  | { type: 'snapshot'; snapshot: Snapshot }
  /** The sim wants the clock stopped (a war started or ended). Single-player only. */
  | { type: 'autoPause'; reason: string }
  | { type: 'inbox'; items: InboxItem[] }
  | { type: 'outcomes'; outcomes: ActionOutcome[] }
  | { type: 'lobby'; lobby: Lobby }
  | { type: 'error'; message: string };

/** First message on a multiplayer socket: join a room, with the token of an earlier visit if any. */
export type ToServer = ToSession | { type: 'hello'; room: string; name: string; token?: string };

export type FromServer =
  | FromSession
  /** Joined: keep the token (localStorage) to get the same seat back after a reconnect. */
  | { type: 'welcome'; room: string; playerId: string; token: string }
  | { type: 'rejected'; reason: string };

/** The web worker speaks the same messages as the session. */
export type ToWorker = ToSession;
export type FromWorker = FromSession;

export type { DecisionRecord };
