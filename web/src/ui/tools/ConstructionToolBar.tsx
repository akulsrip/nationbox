import { BUILDINGS, buildSlots, buildSpeed, defaultContent } from '@nationbox/sim';
import type { Action, BuildingKind, Nation, WorldMap } from '@nationbox/sim';
import { money, pct } from '../format';
import { KIND_LABEL } from './construction';

/** The bottom bar while the construction tool is open: pick a building, see the queue. */
export function ConstructionToolBar({
  map,
  nation,
  kind,
  setKind,
  onClose,
  onTable,
  act,
}: {
  map: WorldMap;
  nation: Nation;
  kind: BuildingKind;
  setKind: (k: BuildingKind) => void;
  onClose: () => void;
  onTable: () => void;
  act: (...a: Action[]) => void;
}) {
  const slots = buildSlots(nation, defaultContent);
  const speed = buildSpeed(nation, defaultContent);
  return (
    <footer className="bottombar toolbar" data-testid="tool-construction">
      <div className="bargroup gold">
        <span className="bargroup-name">Construction</span>
        <div className="bargroup-buttons">
          {BUILDINGS.map((k) => (
            <button
              key={k}
              className={kind === k ? 'on' : ''}
              onClick={() => setKind(k)}
              data-testid={`tool-kind-${k}`}
            >
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
      </div>
      <div className="toolstats">
        <span>
          Slots {nation.construction.length} of {slots}
        </span>
        <span>Treasury {money(nation.resources.treasury)}</span>
        <span>Speed ×{speed.toFixed(2)}</span>
      </div>
      <div className="toolqueue" data-testid="tool-queue">
        {nation.construction.length === 0 && (
          <span className="muted">Nothing under way. Click a province.</span>
        )}
        {nation.construction.map((p) => (
          <span key={p.province} className="queueitem">
            {KIND_LABEL[p.kind]} in {map.provinces[p.province]?.name} {pct(p.progress / p.total)}
            <button
              title="Cancel (half the price comes back)"
              onClick={() =>
                act({ type: 'cancelBuild', nationId: nation.id, province: p.province })
              }
            >
              ✕
            </button>
          </span>
        ))}
      </div>
      <div className="bargroup-buttons">
        <button onClick={onTable} data-testid="tool-table">
          Table
        </button>
        <button onClick={onClose} data-testid="tool-close">
          Close (Esc)
        </button>
      </div>
    </footer>
  );
}
