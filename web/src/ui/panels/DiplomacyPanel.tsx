import { defaultContent } from '@nationbox/sim';
import { pct } from '../format';
import type { PanelProps } from './types';

export function DiplomacyPanel({ snap, nation, view, act }: PanelProps) {
  const m = defaultContent.balance.market;
  const pc = nation.resources.politicalCapital;
  return (
    <>
      <p className="muted">
        Only neighbours (a shared border, strait or sea route) can be dealt with. A trade deal costs{' '}
        {m.dealCost} political capital and is accepted if tension is low enough, an embargo costs{' '}
        {m.embargoCost}. You have {pc.toFixed(1)}.
      </p>
      <table>
        <thead>
          <tr>
            <th>Nation</th>
            <th>Tension</th>
            <th>Trade</th>
            <th>Trade deal</th>
            <th>Embargo</th>
            <th>War</th>
          </tr>
        </thead>
        <tbody>
          {view.neighbours.map((n) => {
            const other = snap.nations.find((x) => x.id === n.id);
            const rel = snap.relations.find(
              (r) => (r.a === n.id && r.b === nation.id) || (r.b === n.id && r.a === nation.id),
            );
            if (!other || !rel) return null;
            const atWar = snap.wars.some(
              (w) =>
                (w.attacker === nation.id && w.defender === n.id) ||
                (w.defender === nation.id && w.attacker === n.id),
            );
            const tooTense = rel.tension > n.dealMaxTension;
            const mine = rel.embargo === nation.id;
            return (
              <tr key={n.id} data-testid={`nation-row-${n.id}`}>
                <td>{other.name}</td>
                <td title={`Accepts a deal below ${pct(n.dealMaxTension)}`}>{pct(rel.tension)}</td>
                <td>{rel.trade.toFixed(1)}</td>
                <td>
                  {rel.deal ? (
                    'In force'
                  ) : (
                    <button
                      disabled={rel.embargo !== null || tooTense || pc < m.dealCost || atWar}
                      title={
                        rel.embargo !== null
                          ? 'An embargo is in force'
                          : tooTense
                            ? `Tension too high (accepts below ${pct(n.dealMaxTension)})`
                            : ''
                      }
                      onClick={() =>
                        act({ type: 'proposeTradeDeal', nationId: nation.id, target: n.id })
                      }
                      data-testid={`deal-${n.id}`}
                    >
                      Propose ({m.dealCost} PC)
                    </button>
                  )}
                </td>
                <td>
                  {mine ? (
                    <button
                      onClick={() =>
                        act({ type: 'setEmbargo', nationId: nation.id, target: n.id, on: false })
                      }
                      data-testid={`lift-${n.id}`}
                    >
                      Lift
                    </button>
                  ) : rel.embargo ? (
                    'Imposed on you'
                  ) : (
                    <button
                      disabled={pc < m.embargoCost}
                      onClick={() =>
                        act({ type: 'setEmbargo', nationId: nation.id, target: n.id, on: true })
                      }
                      data-testid={`embargo-${n.id}`}
                    >
                      Impose ({m.embargoCost} PC)
                    </button>
                  )}
                </td>
                <td>
                  {atWar ? (
                    'At war'
                  ) : (
                    <button
                      disabled={n.cannotDeclare !== null || pc < n.declareCost}
                      title={
                        n.cannotDeclare ??
                        `Casus belli: ${n.casusBelli}${n.casusBelli === 'none' ? ' (costs war support)' : ''}`
                      }
                      onClick={() => act({ type: 'declareWar', nationId: nation.id, target: n.id })}
                      data-testid={`declare-${n.id}`}
                    >
                      Declare ({n.declareCost.toFixed(0)} PC)
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
