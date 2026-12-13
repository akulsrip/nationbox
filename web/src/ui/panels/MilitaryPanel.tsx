import { defaultContent, totalForces } from '@nationbox/sim';
import type { Stance } from '@nationbox/sim';
import { num, pct } from '../format';
import type { PanelProps } from './types';

const STANCES: { id: Stance; label: string }[] = [
  { id: 'hold', label: 'Hold' },
  { id: 'defend', label: 'Defend in depth' },
  { id: 'advance', label: 'Advance' },
];

export function MilitaryPanel({ snap, map, nation, view, act }: PanelProps) {
  const peaceCost = defaultContent.balance.war.peaceCost;
  const wars = snap.wars.filter((w) => w.attacker === nation.id || w.defender === nation.id);
  const name = (id: string): string => snap.nations.find((n) => n.id === id)?.name ?? id;
  return (
    <>
      <h3>Forces</h3>
      <p className="muted">
        {num(totalForces(nation))} divisions. They follow military industry and are rebuilt faster
        in wartime, limited by manpower ({num(nation.resources.manpower)} M), ore and fuel.
      </p>
      <ul className="plain">
        {defaultContent.units.map(({ id: u }) => (
          <li key={u}>
            {u}: {num(nation.forces[u])}
          </li>
        ))}
      </ul>
      <h3>Wars</h3>
      {wars.length === 0 && (
        <p className="muted">You are at peace. Declare war from the Diplomacy panel.</p>
      )}
      {wars.map((w) => {
        const side = w.attacker === nation.id ? 'attacker' : 'defender';
        const enemy = side === 'attacker' ? w.defender : w.attacker;
        const info = view.wars.find((x) => x.id === w.id);
        const orders = w.orders[side];
        return (
          <div className="card war" key={w.id} data-testid={`war-${w.id}`}>
            <h4>
              War with {name(enemy)} <span className="muted">({w.casusBelli})</span>
            </h4>
            <dl>
              <dt>War score</dt>
              <dd>{info ? (info.score >= 0 ? '+' : '') + pct(info.score) : '—'}</dd>
              <dt>Divisions lost (you / them)</dt>
              <dd>
                {num(w.losses[side])} /{' '}
                {num(w.losses[side === 'attacker' ? 'defender' : 'attacker'])}
              </dd>
              <dt>War support (you / them)</dt>
              <dd>
                {pct(nation.resources.warSupport)} /{' '}
                {pct(snap.nations.find((n) => n.id === enemy)?.resources.warSupport ?? 0)}
              </dd>
            </dl>
            <label className="slider">
              <span>Stance</span>
              <select
                value={orders.stance}
                onChange={(e) =>
                  act({
                    type: 'setFrontOrders',
                    nationId: nation.id,
                    warId: w.id,
                    stance: e.target.value as Stance,
                    objective: orders.objective,
                  })
                }
                data-testid={`stance-${w.id}`}
              >
                {STANCES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="slider">
              <span>Objective</span>
              <select
                value={orders.objective ?? ''}
                onChange={(e) =>
                  act({
                    type: 'setFrontOrders',
                    nationId: nation.id,
                    warId: w.id,
                    stance: orders.stance,
                    objective: e.target.value === '' ? null : Number(e.target.value),
                  })
                }
                data-testid={`objective-${w.id}`}
              >
                <option value="">None</option>
                {(info?.objectives ?? []).map((p) => (
                  <option key={p} value={p}>
                    {map.provinces[p]?.name ?? p}
                  </option>
                ))}
              </select>
            </label>
            <button
              disabled={!info?.peaceAcceptable || nation.resources.politicalCapital < peaceCost}
              title={
                info?.peaceAcceptable
                  ? 'The enemy would accept peace now'
                  : 'The enemy refuses: it still has the will and the means to fight (or you are not clearly winning)'
              }
              onClick={() => act({ type: 'proposePeace', nationId: nation.id, warId: w.id })}
              data-testid={`peace-${w.id}`}
            >
              Ask for peace ({peaceCost} PC)
            </button>
          </div>
        );
      })}
    </>
  );
}
