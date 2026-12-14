import type { SaveHeader } from './saves/format';
import type {
  Action,
  ActionOutcome,
  BranchId,
  CasusBelli,
  DecisionRecord,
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
  wars: { id: string; score: number; peaceAcceptable: boolean; objectives: number[] }[];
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

export type ToWorker =
  | { type: 'generate'; seed: number; nations: number; startYear?: number }
  /** Auto-pause mode (see settings). */
  | { type: 'settings'; autoPause: 'major' | 'all' | 'off' }
  /** speed 0 pauses; 1 to 4 run faster and faster. */
  | { type: 'speed'; speed: number }
  /** Hand a nation to the player: the AI stops deciding for it. */
  | { type: 'takeOver'; nationId: string; permanent?: boolean }
  /** Build a save file of the running game and send it back as `saveData`. */
  | { type: 'save'; id: string; label: string; kind: SaveHeader['kind'] }
  /** Replace the running game with the one in a save file. */
  | { type: 'load'; text: string }
  /** Player actions, applied at once (also while paused). */
  | { type: 'actions'; actions: Action[] };

export type FromWorker =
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
  | { type: 'snapshot'; snapshot: Snapshot }
  /** The sim wants the clock stopped (a war started or ended). */
  | { type: 'autoPause'; reason: string }
  | { type: 'inbox'; items: InboxItem[] }
  | { type: 'outcomes'; outcomes: ActionOutcome[] }
  | { type: 'error'; message: string };

export type { DecisionRecord };
