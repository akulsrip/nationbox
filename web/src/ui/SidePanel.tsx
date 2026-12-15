import { useState } from 'react';
import {
  authoritarianism,
  authoritarianismTerms,
  defaultContent,
  ideologyDef,
  yearOf,
} from '@nationbox/sim';
import type { LeaderCause, WorldMap } from '@nationbox/sim';
import type { InboxItem, Snapshot } from '../protocol';
import { FINITE_LABELS, ownersOf } from '../map/palette';
import { NewsTab } from './NewsTab';
import { AdvisorTab } from './AdvisorTab';
import { markHelp, markNotesRead, useHelp } from '../help/store';
import { useSettings } from '../settings';
import { Flag } from './Flag';
import { Tip } from './Tip';
import { governmentLabel, memoKind, money, num, pct } from './format';
import { fogNumber, knowledge, knowledgeLabel } from './fog';

interface Props {
  map: WorldMap;
  snap: Snapshot;
  selected: number | null;
  /** Index of the player's nation, or null before the game starts. */
  yours: number | null;
  inbox: InboxItem[];
  /** The chief of staff's name and the way to open a panel from a memo (single-player and multiplayer both). */
  chief?: string;
  onOpenPanel?: (panel: string) => void;
}

const LEADER_CAUSE: Record<LeaderCause, string> = {
  start: 'ruling at the start',
  election: 'won an election',
  death: 'succeeded a late leader',
  coup: 'took power in a coup',
  assassination: 'came to power after an assassination',
  revolution: 'came to power in a revolution',
};

type Tab = 'province' | 'nation' | 'decisions' | 'news' | 'inbox' | 'advisor';

export function SidePanel({ map, snap, selected, yours, inbox, chief, onOpenPanel }: Props) {
  const [tab, setTabState] = useState<Tab>('province');
  const settings = useSettings();
  const help = useHelp();
  const unread = help.log.filter((n) => !n.read).length;
  const advisor = settings.helper && !!chief && yours !== null;
  const setTab = (t: Tab): void => {
    setTabState(t);
    if (t === 'news') markHelp('news');
    if (t === 'advisor') markNotesRead();
  };
  const owners = ownersOf(snap, map.provinces.length);
  const province = selected !== null ? map.provinces[selected] : undefined;
  const ownerIndex = selected !== null ? (owners[selected] as number) : -1;
  const focus = ownerIndex >= 0 ? ownerIndex : yours;
  const nation = focus !== null && focus !== undefined ? snap.nations[focus] : undefined;
  const mine = yours !== null && yours !== undefined ? snap.nations[yours] : undefined;
  const know = nation ? knowledge(snap, mine, nation) : 1;
  const ps = selected !== null ? snap.provinceState[selected] : undefined;
  const occupier = ps?.occupier ? snap.nations.find((n) => n.id === ps.occupier) : undefined;

  return (
    <aside className="side" data-testid="side">
      {nation && (
        <div className="keystrip" data-testid="keystrip">
          <strong>
            <Flag id={nation.id} height={18} /> {nation.name}
          </strong>
          <span className="chip">{governmentLabel(nation)}</span>
          <span className="chip">{nation.provinces.length} provinces</span>
          <span className="chip">{num(nation.population)} M people</span>
          <span className="chip">{money(nation.lastTick.output)} output</span>
        </div>
      )}
      <div className="tabs">
        {(
          [
            'province',
            'nation',
            'decisions',
            'news',
            'inbox',
            ...(advisor ? ['advisor'] : []),
          ] as Tab[]
        ).map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {t === 'decisions'
              ? 'AI'
              : t === 'inbox'
                ? `Inbox${inbox.length > 0 ? ` (${inbox.length})` : ''}`
                : t === 'advisor'
                  ? `Advisor${unread > 0 ? ` (${unread})` : ''}`
                  : t[0]?.toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      {tab === 'advisor' && advisor && chief && (
        <AdvisorTab chief={chief} onOpen={(p) => onOpenPanel?.(p)} />
      )}
      {tab === 'news' && <NewsTab state={{ ...snap, map }} mine={mine} />}
      {tab === 'inbox' && (
        <div className="card" data-testid="inbox">
          <h2>Inbox</h2>
          {inbox.length === 0 && <p className="muted">Nothing yet.</p>}
          {inbox.map((m, i) => (
            <p
              key={`${m.date}-${i}`}
              className={`memo ${memoKind(m.date)}${m.major ? ' major' : ''}`}
            >
              <span className="muted">{m.date}</span> {m.text}
            </p>
          ))}
        </div>
      )}
      {tab === 'province' &&
        (province && ps ? (
          <div className="card">
            <h2>{province.name}</h2>
            <dl>
              <dt>Owner</dt>
              <dd>{snap.nations[ownerIndex]?.name ?? '—'}</dd>
              {occupier && (
                <>
                  <dt>Occupied by</dt>
                  <dd>{occupier.name}</dd>
                </>
              )}
              <dt>Culture</dt>
              <dd>{map.cultures[province.culture]?.name ?? province.culture}</dd>
              <dt>Population</dt>
              <dd>{num(province.population)} M</dd>
              <dt>Terrain</dt>
              <dd>
                {province.biome}
                {province.coastal ? ', coastal' : ''}
              </dd>
              <dt>Separatist unrest</dt>
              <dd>{pct(ps.unrest)}</dd>
              <dt>Land health</dt>
              <dd>
                food {pct(ps.health.food)}, timber {pct(ps.health.timber)}
              </dd>
              {FINITE_LABELS.map(({ key, label }) => (
                <div className="row" key={key}>
                  <dt>{label} left</dt>
                  <dd>{num(ps.reserves[key], 0)}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : (
          <p className="muted pad">Click a province on the map.</p>
        ))}
      {tab === 'nation' &&
        (nation ? (
          <div className="card" data-testid="nation-card">
            <h2>{nation.name}</h2>
            <dl>
              <dt>Government</dt>
              <dd>{governmentLabel(nation)}</dd>
              <dt>Authoritarianism</dt>
              <dd
                title={authoritarianismTerms(nation, defaultContent)
                  .map((t) => `${t.label}: ${Math.round(t.value)}`)
                  .join('\n')}
              >
                {Math.round(authoritarianism(nation, defaultContent))} / 100
              </dd>
              <dt>Ideology</dt>
              <dd>{ideologyDef(defaultContent, nation.ideology).name}</dd>
              <dt>Leader</dt>
              <dd data-testid="leader">
                {nation.leader.name}, {Math.round(yearOf(snap) - nation.leader.birthYear)}
              </dd>
              <dt>In office</dt>
              <dd>
                {Math.max(0, Math.round(yearOf(snap) - nation.leader.sinceYear))} years (
                {LEADER_CAUSE[nation.leader.cause]})
              </dd>
              <dt>Provinces</dt>
              <dd>{nation.provinces.length}</dd>
              <dt>Population</dt>
              <dd>{num(nation.population)} M</dd>
              <dt>Output</dt>
              <dd>
                <Tip
                  lines={[
                    ['Revenue (tax)', money(nation.lastTick.revenue)],
                    ['Upkeep', `-${money(nation.lastTick.upkeep)}`],
                    ['Spending', `-${money(nation.lastTick.spending)}`],
                    ['Tax rate', pct(nation.policy.taxRate)],
                  ]}
                >
                  <span className="stat-hover">{money(nation.lastTick.output)}</span>
                </Tip>
              </dd>
              <dt>Intelligence</dt>
              <dd data-testid="knowledge">
                {knowledgeLabel(know)} ({pct(know)})
              </dd>
              <dt>Treasury</dt>
              <dd>{fogNumber(nation.resources.treasury, know, `${nation.id}t`, money)}</dd>
              <dt>Divisions</dt>
              <dd>
                {fogNumber(
                  Object.values(nation.forces).reduce((a, b) => a + b, 0),
                  Math.max(know, 0.5),
                  `${nation.id}d`,
                  (v) => num(v),
                )}
              </dd>
              <dt>Techs</dt>
              <dd>
                {fogNumber(nation.research.techs.length, know, `${nation.id}k`, (v) =>
                  String(Math.round(v)),
                )}
              </dd>
              <dt>Stability</dt>
              <dd>{fogNumber(nation.resources.stability, know, `${nation.id}s`, pct)}</dd>
              <dt>At war with</dt>
              <dd>
                {snap.wars
                  .filter((w) => w.attacker === nation.id || w.defender === nation.id)
                  .map(
                    (w) =>
                      snap.nations.find(
                        (n) => n.id === (w.attacker === nation.id ? w.defender : w.attacker),
                      )?.name,
                  )
                  .join(', ') || 'nobody'}
              </dd>
            </dl>
            {know >= 0.5 ? (
              <>
                <h3>Cabinet</h3>
                <ul className="plain">
                  {nation.cabinet.map((m) => (
                    <li key={m.ministry}>
                      {m.ministry}: {m.name} (skill {pct(m.skill)})
                    </li>
                  ))}
                </ul>
                <h3>Factions</h3>
                <ul className="plain">
                  {nation.factions.map((f) => (
                    <li key={f.id}>
                      {f.id}: approval {pct(f.approval)}, power {pct(f.power)}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="muted" data-testid="fogged">
                Cabinet and factions are hidden. Build an agent network in the Intelligence panel.
              </p>
            )}
          </div>
        ) : (
          <p className="muted pad">Select a province to see its nation.</p>
        ))}
      {tab === 'decisions' &&
        (nation ? (
          <div className="card" data-testid="decisions">
            <h2>{nation.name}: recent decisions</h2>
            {know < 0.5 && (
              <p className="muted">
                Their plans are hidden. Agents or an alliance would show their reasoning.
              </p>
            )}
            {know >= 0.5 && nation.recentDecisions.length === 0 && (
              <p className="muted">None yet.</p>
            )}
            {[...(know >= 0.5 ? nation.recentDecisions : [])]
              .slice(-8)
              .reverse()
              .map((d) => (
                <div className="decision" key={`${d.tick}-${d.kind}`}>
                  <b>{d.kind}</b>: {d.choice}
                  <ul className="plain small">
                    {d.reasons.slice(0, 3).map((r) => (
                      <li key={r.factor}>
                        {r.contribution >= 0 ? '+' : ''}
                        {r.contribution.toFixed(2)} {r.factor}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </div>
        ) : (
          <p className="muted pad">Select a province to see its nation.</p>
        ))}
    </aside>
  );
}
