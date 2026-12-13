import { formatDate } from '@nationbox/sim';
import type { Nation } from '@nationbox/sim';
import type { Snapshot } from '../protocol';
import { MAP_MODES } from '../map/palette';
import type { MapMode } from '../map/palette';
import { Tip } from './Tip';
import { money, num, pct } from './format';

interface Props {
  snap: Snapshot;
  nation: Nation | null;
  speed: number;
  setSpeed: (s: number) => void;
  mode: MapMode;
  setMode: (m: MapMode) => void;
}

const SPEEDS = [
  { s: 0, label: '❚❚', title: 'Pause' },
  { s: 1, label: '▶', title: 'Slow (10 days a second)' },
  { s: 2, label: '▶▶', title: 'Normal (50 days a second)' },
  { s: 3, label: '▶▶▶', title: 'Fast (200 days a second)' },
  { s: 4, label: '▶▶▶▶', title: 'Fastest (600 days a second)' },
];

export function TopBar({ snap, nation, speed, setSpeed, mode, setMode }: Props) {
  const t = nation?.lastTick;
  const weightedApproval = nation
    ? nation.factions.reduce((a, f) => a + f.approval * f.power, 0)
    : 0;
  return (
    <header className="topbar">
      <div className="clock" data-testid="date">
        {formatDate(snap.date)}
      </div>
      <div className="speeds">
        {SPEEDS.map((x) => (
          <button
            key={x.s}
            title={x.title}
            className={speed === x.s ? 'on' : ''}
            onClick={() => setSpeed(x.s)}
            data-testid={`speed-${x.s}`}
          >
            {x.label}
          </button>
        ))}
      </div>
      {nation && t ? (
        <div className="stats" data-testid="stats">
          <Tip
            lines={[
              ['Output', money(t.output)],
              ['Revenue (tax)', money(t.revenue)],
              ['Upkeep', `-${money(t.upkeep)}`],
              ['Spending', `-${money(t.spending)}`],
              ['Tax rate', pct(nation.policy.taxRate)],
            ]}
          >
            <span className="stat">Treasury {money(nation.resources.treasury)}</span>
          </Tip>
          <Tip
            lines={[
              ['Government', nation.government],
              ['Per year', 'set by government type'],
            ]}
          >
            <span className="stat">Political capital {num(nation.resources.politicalCapital)}</span>
          </Tip>
          <Tip
            lines={[
              ['Faction approval (weighted)', pct(weightedApproval)],
              ['Separatist unrest', pct(t.unrest)],
              ['Food met', pct(t.resources.satisfaction.food)],
            ]}
          >
            <span className="stat">Stability {pct(nation.resources.stability)}</span>
          </Tip>
          <Tip
            lines={[
              [
                'At war',
                String(
                  snap.wars.filter((w) => w.attacker === nation.id || w.defender === nation.id)
                    .length,
                ),
              ],
              ['Falls with casualties and long wars', ''],
            ]}
          >
            <span className="stat">War support {pct(nation.resources.warSupport)}</span>
          </Tip>
          <Tip
            lines={[
              ['Divisions', num(Object.values(nation.forces).reduce((a, b) => a + b, 0))],
              ['Pulled from industry by conscription', ''],
            ]}
          >
            <span className="stat">Manpower {num(nation.resources.manpower)}</span>
          </Tip>
        </div>
      ) : (
        <div className="stats muted">Pick a nation to take over</div>
      )}
      <nav className="modes" data-testid="modes">
        {MAP_MODES.map((m) => (
          <button
            key={m.id}
            className={mode === m.id ? 'on' : ''}
            onClick={() => setMode(m.id)}
            data-testid={`mode-${m.id}`}
          >
            {m.label}
          </button>
        ))}
      </nav>
    </header>
  );
}
