import type { Action, Nation } from '@nationbox/sim';
import type { WorldMap } from '@nationbox/sim';
import type { PlayerView, Snapshot } from '../../protocol';

export interface PanelProps {
  snap: Snapshot;
  map: WorldMap;
  nation: Nation;
  view: PlayerView;
  act: (...actions: Action[]) => void;
}
