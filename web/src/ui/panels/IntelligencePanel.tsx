import { useState } from 'react';
import {
  cannotRun,
  counterLevel,
  defaultContent,
  knowledgeOf,
  networkIn,
  operationDef,
  successChance,
} from '@nationbox/sim';
import type { GameState, OperationId } from '@nationbox/sim';
import { pct } from '../format';
import type { PanelProps } from './types';

const TARGET_OPS: OperationId[] = [
  'gatherIntel',
  'stealTech',
  'sabotage',
  'fundRebels',
  'propaganda',
  'assassinate',
];
const SHORT: Record<OperationId, string> = {
  gatherIntel: 'Gather',
  stealTech: 'Steal tech',
  sabotage: 'Sabotage',
  fundRebels: 'Rebels',
  propaganda: 'Propaganda',
  counterIntel: 'Counter',
  assassinate: 'Assassinate',
};

export function IntelligencePanel({ snap, map, nation, act }: PanelProps) {
  const gs: GameState = { ...snap, map };
  const b = defaultContent.balance.intel;
  const [share, setShare] = useState(nation.intel.share);
  const [focus, setFocus] = useState<string>(nation.intel.focus ?? '');
  const others = snap.nations.filter((n) => n.id !== nation.id && !n.defunct);
  const chief = nation.cabinet.find((m) => m.ministry === 'intelligence');
  const shareOptions = [0, 0.005, 0.01, 0.02, 0.05, b.maxShare];
  const counter = defaultContent.intel.operations.find((o) => o.id === 'counterIntel');
  const counterWhy = cannotRun(gs, nation, 'counterIntel', undefined, defaultContent);
  const name = (id: string | null): string => snap.nations.find((n) => n.id === id)?.name ?? '—';
  return (
    <>
      <p className="muted">
        The agency spends a share of yearly revenue on agent networks. Networks grow faster in the
        focus nation and fade without funding. Operations cost political capital and money, can be
        exposed, and then cause an incident. Chief:{' '}
        {chief ? `${chief.name} (skill ${pct(chief.skill)})` : '—'}. Counter-intelligence now{' '}
        {pct(counterLevel(nation, defaultContent))}.
      </p>
      <div className="row" data-testid="intel-funding">
        <label>
          Funding{' '}
          <select
            value={share}
            onChange={(e) => setShare(Number(e.target.value))}
            data-testid="intel-share"
          >
            {shareOptions.map((s) => (
              <option key={s} value={s}>
                {(s * 100).toFixed(1)}% of revenue
              </option>
            ))}
          </select>
        </label>{' '}
        <label>
          Focus{' '}
          <select
            value={focus}
            onChange={(e) => setFocus(e.target.value)}
            data-testid="intel-focus"
          >
            <option value="">nobody (spread evenly)</option>
            {others.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
              </option>
            ))}
          </select>
        </label>{' '}
        <button
          className="primary"
          disabled={
            (share === nation.intel.share && focus === (nation.intel.focus ?? '')) ||
            (share !== nation.intel.share && nation.resources.politicalCapital < b.shareChangeCost)
          }
          onClick={() =>
            act({
              type: 'setIntel',
              nationId: nation.id,
              share,
              focus: focus === '' ? null : focus,
            })
          }
          data-testid="intel-apply"
        >
          Apply{share !== nation.intel.share ? ` (${b.shareChangeCost} PC)` : ''}
        </button>
      </div>
      <table>
        <thead>
          <tr>
            <th>Nation</th>
            <th>Network</th>
            <th>Knowledge</th>
            <th>Operations (chance)</th>
          </tr>
        </thead>
        <tbody>
          {others.map((o) => (
            <tr key={o.id} data-testid={`intel-row-${o.id}`}>
              <td>{o.name}</td>
              <td>{pct(networkIn(nation, o.id))}</td>
              <td>{pct(knowledgeOf(snap, nation, o, defaultContent))}</td>
              <td>
                {TARGET_OPS.map((op) => {
                  const def = operationDef(defaultContent, op);
                  const why = cannotRun(gs, nation, op, o.id, defaultContent);
                  const chance = successChance(nation, o, def, defaultContent);
                  return (
                    <button
                      key={op}
                      disabled={why !== null}
                      title={`${def.description} ${def.cost} PC. ${why ?? ''}`}
                      onClick={() =>
                        act({ type: 'runOperation', nationId: nation.id, op, target: o.id })
                      }
                      data-testid={`op-${op}-${o.id}`}
                    >
                      {SHORT[op]} {pct(chance)}
                    </button>
                  );
                })}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {counter && (
        <p>
          <button
            disabled={counterWhy !== null}
            title={`${counter.description} ${counter.cost} PC. ${counterWhy ?? ''}`}
            onClick={() => act({ type: 'runOperation', nationId: nation.id, op: 'counterIntel' })}
            data-testid="op-counterIntel"
          >
            {counter.name} ({counter.cost} PC)
          </button>
        </p>
      )}
      <h3>Your operations</h3>
      {nation.intel.log.length === 0 && <p className="muted">None yet.</p>}
      <ul className="plain" data-testid="intel-log">
        {[...nation.intel.log].reverse().map((r) => (
          <li key={`${r.tick}-${r.op}`}>
            {operationDef(defaultContent, r.op).name}
            {r.other ? ` on ${name(r.other)}` : ''}: {r.success ? r.note : 'failed'}
            {r.exposed ? ' (exposed)' : ''}
          </li>
        ))}
      </ul>
      <h3>Foreign operations against you</h3>
      {nation.intel.incidents.length === 0 && <p className="muted">None noticed.</p>}
      <ul className="plain">
        {[...nation.intel.incidents].reverse().map((r) => (
          <li key={`${r.tick}-${r.op}-${r.other}`}>
            {name(r.other)}: {r.note}
            {r.success ? '' : ' (failed)'}
          </li>
        ))}
      </ul>
    </>
  );
}
