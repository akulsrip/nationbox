import { useState } from 'react';
import { defaultContent, evaluateTreaty, joinOptions, ratifies } from '@nationbox/sim';
import type { GameState, TreatyKind } from '@nationbox/sim';
import { pct } from '../format';
import type { PanelProps } from './types';

export function TreatiesPanel({ snap, map, nation, act }: PanelProps) {
  const pc = nation.resources.politicalCapital;
  const gs: GameState = { ...snap, map };
  const [kind, setKind] = useState<Record<string, TreatyKind>>({});
  const nameOf = (id: string): string => snap.nations.find((n) => n.id === id)?.name ?? id;
  const calls = joinOptions(gs, nation, defaultContent);
  const rels = snap.relations.filter((r) => r.a === nation.id || r.b === nation.id);
  const myBlocs = snap.blocs.filter((b) => b.members.includes(nation.id));
  return (
    <>
      <p className="muted">
        Treaties bind you to fight: a guarantee, defensive pact or alliance obliges you to help when
        the partner is attacked (an alliance in any war). Breaking one costs trust with everyone.
        Democracies need their parliament to ratify. You have {pc.toFixed(1)} political capital.
      </p>
      {nation.diplomacy.offers.length > 0 && (
        <>
          <h3>Offers</h3>
          <ul>
            {nation.diplomacy.offers.map((o) => (
              <li key={o.uid} data-testid={`offer-${o.uid}`}>
                {nameOf(o.from)} offers a{' '}
                {defaultContent.treaties.kinds.find((k) => k.id === o.kind)?.label.toLowerCase()}.{' '}
                <button
                  className="primary"
                  disabled={!ratifies(nation, o.kind, defaultContent).passes}
                  title={
                    ratifies(nation, o.kind, defaultContent).passes
                      ? ''
                      : 'Your parliament would not ratify it'
                  }
                  onClick={() =>
                    act({ type: 'answerTreaty', nationId: nation.id, uid: o.uid, accept: true })
                  }
                  data-testid={`accept-${o.uid}`}
                >
                  Accept
                </button>{' '}
                <button
                  onClick={() =>
                    act({ type: 'answerTreaty', nationId: nation.id, uid: o.uid, accept: false })
                  }
                >
                  Decline
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {calls.length > 0 && (
        <>
          <h3>Calls to arms</h3>
          <ul>
            {calls.map((c) => (
              <li key={`${c.war.id}-${c.enemy}`}>
                {nameOf(c.partner)} ({c.kind}) is at war with {nameOf(c.enemy)}.{' '}
                <button
                  onClick={() => act({ type: 'joinWar', nationId: nation.id, enemy: c.enemy })}
                  data-testid={`join-${c.enemy}`}
                >
                  Declare war on {nameOf(c.enemy)} ({defaultContent.balance.diplomacy.joinCost} PC)
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <table>
        <thead>
          <tr>
            <th>Nation</th>
            <th>Opinion</th>
            <th>Trust</th>
            <th>Treaty</th>
            <th>New treaty</th>
          </tr>
        </thead>
        <tbody>
          {rels.map((r) => {
            const otherId = r.a === nation.id ? r.b : r.a;
            const kinds = defaultContent.treaties.kinds.filter(
              (k) =>
                !r.treaty ||
                k.rank >
                  (defaultContent.treaties.kinds.find((x) => x.id === r.treaty?.kind)?.rank ?? 0),
            );
            const chosen = kind[otherId] ?? kinds[0]?.id;
            const ev = chosen
              ? evaluateTreaty(gs, nation.id, otherId, chosen, defaultContent)
              : null;
            const def = defaultContent.treaties.kinds.find((k) => k.id === chosen);
            return (
              <tr key={otherId} data-testid={`treaty-row-${otherId}`}>
                <td>{nameOf(otherId)}</td>
                <td>{pct(r.opinion)}</td>
                <td>{pct(r.trust)}</td>
                <td>
                  {r.treaty ? (
                    <>
                      {defaultContent.treaties.kinds.find((k) => k.id === r.treaty?.kind)?.label}{' '}
                      <button
                        onClick={() =>
                          act({ type: 'breakTreaty', nationId: nation.id, target: otherId })
                        }
                        data-testid={`break-${otherId}`}
                      >
                        Break
                      </button>
                    </>
                  ) : (
                    'none'
                  )}
                </td>
                <td>
                  {chosen && def && ev && (
                    <>
                      <select
                        value={chosen}
                        onChange={(e) =>
                          setKind({ ...kind, [otherId]: e.target.value as TreatyKind })
                        }
                      >
                        {kinds.map((k) => (
                          <option key={k.id} value={k.id}>
                            {k.label}
                          </option>
                        ))}
                      </select>{' '}
                      <button
                        disabled={pc < def.cost || ev.blocked !== null}
                        title={
                          ev.blocked ??
                          (ev.accepts ? 'They would likely accept' : 'They would likely refuse')
                        }
                        onClick={() =>
                          act({
                            type: 'proposeTreaty',
                            nationId: nation.id,
                            target: otherId,
                            kind: chosen,
                          })
                        }
                        data-testid={`propose-treaty-${otherId}`}
                      >
                        Propose ({def.cost} PC)
                      </button>{' '}
                      <span className="muted">
                        {ev.blocked ?? (ev.accepts ? 'likely yes' : 'likely no')}
                      </span>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3>Blocs</h3>
      {snap.blocs.length === 0 ? (
        <p className="muted">No blocs yet. Three or more allies, or trade partners, form one.</p>
      ) : (
        <ul>
          {snap.blocs.map((b) => (
            <li key={b.id}>
              {b.name} ({b.kind}): {b.members.map(nameOf).join(', ')}
              {myBlocs.includes(b) ? ' (you are a member)' : ''}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
