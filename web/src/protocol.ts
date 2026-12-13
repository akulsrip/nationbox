import type { DecisionRecord, GameState, Pt, WorldMap } from '@nationbox/sim';

/** Everything in the game state except the static map, which is sent once with the world. */
export type Snapshot = Omit<GameState, 'map'>;

/** Closed province outlines and the borders between provinces, in cell coordinates. */
export interface MapGeometry {
  /** Per province: loops of smoothed points. */
  provinceLoops: Pt[][][];
  /** Smoothed border lines between provinces (open or closed) and the coast. */
  borders: { pts: Pt[]; closed: boolean; coast: boolean; inside: number; outside: number }[];
}

export type ToWorker =
  | { type: 'generate'; seed: number; nations: number }
  /** speed 0 pauses; 1 to 4 run faster and faster. */
  | { type: 'speed'; speed: number };

export type FromWorker =
  | { type: 'generating' }
  | { type: 'world'; map: WorldMap; geometry: MapGeometry; snapshot: Snapshot }
  | { type: 'snapshot'; snapshot: Snapshot }
  /** The sim wants the clock stopped (a war started or ended). */
  | { type: 'autoPause'; reason: string }
  | { type: 'error'; message: string };

export type { DecisionRecord };
