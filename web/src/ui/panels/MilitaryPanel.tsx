import {
  airShare,
  defaultContent,
  fatigueOf,
  partisanLoad,
  rebelProvinces,
  rebelShare,
  totalForces,
} from '@nationbox/sim';
import type { AirMission, OccupationPolicy, RebelPolicy, Stance } from '@nationbox/sim';
import { num, pct } from '../format';
import type { PanelProps } from './types';

const STANCES: { id: Stance; label: string }[] = [
  { id: 'hold', label: 'Hold' },
  { id: 'defend', label: 'Defend in depth' },
  { id: 'advance', label: 'Advance' },
];

export function MilitaryPanel({ snap, map, nation, view, act }: PanelProps) {
  const peaceCost = defaultContent.balance.war.peaceCost;
  const load = partisanLoad(snap, nation.id);
  const rebelList = rebelProvinces(snap, nation);
  const heldShare = rebelShare({ map, provinceState: snap.provinceState }, nation, defaultContent);
  const fatigue = fatigueOf(snap, nation, defaultContent);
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
      <p className="muted" data-testid="air-navy">
        Air {num(nation.air)}, navy {num(nation.navy)}
        {nation.bombed > 0 ? `, industry bombed ${pct(nation.bombed)}` : ''}
        {nation.blockade > 0 ? `, blockaded ${pct(nation.blockade)} of sea trade` : ''}.
      </p>
      <label className="slider">
        <span>Occupation policy</span>
        <select
          value={nation.occupationPolicy}
          onChange={(e) =>
            act({
              type: 'setOccupationPolicy',
              nationId: nation.id,
              policy: e.target.value as OccupationPolicy,
            })
          }
          data-testid="occupation-policy"
        >
          <option value="lenient">Lenient (more resistance, cheaper)</option>
          <option value="standard">Standard</option>
          <option value="strict">Strict (less resistance, costs more)</option>
        </select>
      </label>
      {load.held > 0 && (
        <p className="muted">
          You hold {load.held} provinces; partisan resistance averages {pct(load.mean)}, which thins
          supply and costs stability.
        </p>
      )}
      <h3>Rebels at home</h3>
      {rebelList.length === 0 ? (
        <p className="muted" data-testid="rebels">
          No province has rebels. Leader fatigue is {pct(fatigue)}.
        </p>
      ) : (
        <p className="muted" data-testid="rebels">
          Rebels are active in {rebelList.length} provinces, holding {pct(heldShare)} of your
          people. Held provinces yield nothing and cost stability; years of control make them break
          away. Leader fatigue is {pct(fatigue)}.
        </p>
      )}
      <label className="slider">
        <span>Answer to rebels</span>
        <select
          value={nation.rebelPolicy}
          onChange={(e) =>
            act({
              type: 'setRebelPolicy',
              nationId: nation.id,
              policy: e.target.value as RebelPolicy,
            })
          }
          data-testid="rebel-policy"
        >
          <option value="tolerate">Tolerate</option>
          <option value="suppress">Suppress (costs revenue, unrest returns)</option>
          <option value="concede">Concede (costs more, unrest fades)</option>
        </select>
      </label>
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
              <span>
                Air mission (sky:{' '}
                {pct(
                  airShare(
                    nation,
                    snap.nations.find((n) => n.id === enemy) ?? nation,
                    defaultContent,
                  ),
                )}{' '}
                yours)
              </span>
              <select
                value={orders.airMission}
                onChange={(e) =>
                  act({
                    type: 'setAirMission',
                    nationId: nation.id,
                    warId: w.id,
                    mission: e.target.value as AirMission,
                  })
                }
                data-testid={`air-${w.id}`}
              >
                <option value="support">Support the fronts</option>
                <option value="bomb">Bomb enemy industry</option>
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
