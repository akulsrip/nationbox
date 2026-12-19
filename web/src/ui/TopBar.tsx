import {
  formatDate,
  monthsUntilEmpty,
  netPerYear,
  oppositionOf,
  totalExpense,
  totalIncome,
} from '@nationbox/sim';
import type { Nation } from '@nationbox/sim';
import type { Snapshot } from '../protocol';
import { MAP_MODES } from '../map/palette';
import type { MapMode } from '../map/palette';
import { Tip } from './Tip';
import { Icon } from './Icon';
import { SettingsFields } from './SettingsFields';
import { money, num, pct } from './format';

interface Props {
  snap: Snapshot;
  nation: Nation | null;
  speed: number;
  setSpeed: (s: number) => void;
  /** Multiplayer: the speed you asked for (the game runs at the slowest one asked for). */
  requested?: number | null;
  mode: MapMode;
  setMode: (m: MapMode) => void;
  /** Leave the running game (shown while playing). */
  onMenu?: (() => void) | undefined;
}

const SPEEDS = [
  { s: 0, label: '❚❚', title: 'Pause' },
  { s: 1, label: '▶', title: '1 day a second' },
  { s: 2, label: '▶▶', title: '3 days a second' },
  { s: 3, label: '▶▶▶', title: '7 days a second' },
  { s: 4, label: '▶▶▶▶', title: '15 days a second' },
  { s: 5, label: '▶▶▶▶▶', title: '30 days a second' },
];

export function TopBar({
  snap,
  nation,
  speed,
  setSpeed,
  requested = null,
  mode,
  setMode,
  onMenu,
}: Props) {
  const t = nation?.lastTick;
  const opposition = nation ? oppositionOf(snap, nation.id) : null;
  const weightedApproval = nation
    ? nation.factions.reduce((a, f) => a + f.approval * f.power, 0)
    : 0;
  return (
    <header className="topbar">
      <div className="clock" data-testid="date">
        {formatDate(snap.date)}
      </div>
      <label className="layers" title="Map layer">
        <span className="muted">Layer</span>
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value as MapMode)}
          data-testid="mode-select"
        >
          {MAP_MODES.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      {opposition && nation ? (
        <div className="stats" data-testid="stats">
          <span className="stat violet">
            <Icon name="crown" />
            <span className="stat-label">Opposition capital</span>
            <b>{num(opposition.politicalCapital)}</b>
          </span>
          <span className="stat teal">
            <Icon name="shield" />
            <span className="stat-label">Your support</span>
            <b>{pct(opposition.support)}</b>
          </span>
          <span className="stat red">
            <Icon name="flag" />
            <span className="stat-label">Government mandate</span>
            <b>{pct(nation.parliament.mandate)}</b>
          </span>
        </div>
      ) : nation && t ? (
        <div className="stats" data-testid="stats">
          <Tip
            lines={[
              ['Income per year', money(totalIncome(nation.cash))],
              ['Expenses per year', `-${money(totalExpense(nation.cash))}`],
              ['Net per year', money(netPerYear(nation.cash))],
              [
                'Months until empty',
                monthsUntilEmpty(nation) === null
                  ? 'not falling'
                  : num(monthsUntilEmpty(nation) ?? 0),
              ],
              ['Details', 'Budget panel'],
            ]}
          >
            <span className="stat gold">
              <Icon name="coin" />
              <span className="stat-label">Treasury</span>
              <b>{money(nation.resources.treasury)}</b>
            </span>
          </Tip>
          <Tip
            lines={[
              ['Government', nation.government],
              ['Per year', 'set by government type'],
            ]}
          >
            <span className="stat violet">
              <Icon name="crown" />
              <span className="stat-label">Political capital</span>
              <b>{num(nation.resources.politicalCapital)}</b>
            </span>
          </Tip>
          <Tip
            lines={[
              ['Faction approval (weighted)', pct(weightedApproval)],
              ['Separatist unrest', pct(t.unrest)],
              ['Food met', pct(t.resources.satisfaction.food)],
            ]}
          >
            <span className="stat teal">
              <Icon name="shield" />
              <span className="stat-label">Stability</span>
              <b>{pct(nation.resources.stability)}</b>
            </span>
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
            <span className="stat red">
              <Icon name="flag" />
              <span className="stat-label">War support</span>
              <b>{pct(nation.resources.warSupport)}</b>
            </span>
          </Tip>
          <Tip
            lines={[
              ['Divisions', num(Object.values(nation.forces).reduce((a, b) => a + b, 0))],
              ['Pulled from industry by conscription', ''],
            ]}
          >
            <span className="stat blue">
              <Icon name="people" />
              <span className="stat-label">Manpower</span>
              <b>{num(nation.resources.manpower)}</b>
            </span>
          </Tip>
        </div>
      ) : (
        <div className="stats muted">Pick a nation to take over</div>
      )}
      {onMenu && (
        <button
          className="menu-btn"
          title="Quit to the menu or start a new game"
          onClick={onMenu}
          data-testid="menu"
        >
          Menu
        </button>
      )}
      <details className="settings-pop" data-testid="settings">
        <summary title="Settings">
          <Icon name="settings" />
        </summary>
        <div className="settings-box">
          <SettingsFields />
        </div>
      </details>
      <div className="speeds">
        {SPEEDS.map((x) => (
          <button
            key={x.s}
            title={requested === x.s ? `${x.title}: your choice` : x.title}
            className={`${speed === x.s ? 'on' : ''} ${requested === x.s ? 'mine' : ''}`.trim()}
            onClick={() => setSpeed(x.s)}
            data-testid={`speed-${x.s}`}
          >
            {x.label}
          </button>
        ))}
      </div>
    </header>
  );
}
