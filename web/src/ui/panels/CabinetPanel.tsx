import { useState } from 'react';
import { defaultContent, skillEffect } from '@nationbox/sim';
import type { Ministry } from '@nationbox/sim';
import { pct } from '../format';
import { CoupRisk } from '../CoupRisk';
import type { PanelProps } from './types';

export function CabinetPanel(props: PanelProps) {
  const { nation, act } = props;
  const x = defaultContent.balance.ministers;
  const pc = nation.resources.politicalCapital;
  const [confirm, setConfirm] = useState<Ministry | null>(null);
  return (
    <>
      <p className="muted">
        Replacing a minister costs {x.changeCost} political capital and angers their faction. Skill
        gives the ministry a small bonus; ministers with low loyalty and high ambition may resign.
        You have {pc.toFixed(1)} political capital.
      </p>
      <CoupRisk {...props} />
      <table>
        <thead>
          <tr>
            <th>Ministry</th>
            <th>Minister</th>
            <th>Skill</th>
            <th>Loyalty</th>
            <th>Ambition</th>
            <th>Faction</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {nation.cabinet.map((m) => (
            <tr key={m.ministry} data-testid={`minister-${m.ministry}`}>
              <td>{m.ministry}</td>
              <td>{m.name}</td>
              <td
                title={`Ministry effect now ${(skillEffect(nation, m.ministry, defaultContent) * 100).toFixed(1)}%`}
              >
                {pct(m.skill)}
              </td>
              <td>{pct(m.loyalty)}</td>
              <td>{pct(m.ambition)}</td>
              <td>{m.faction}</td>
              <td>
                {confirm === m.ministry ? (
                  <>
                    <button
                      className="primary"
                      disabled={pc < x.changeCost}
                      onClick={() => {
                        act({ type: 'setMinister', nationId: nation.id, ministry: m.ministry });
                        setConfirm(null);
                      }}
                      data-testid={`confirm-${m.ministry}`}
                    >
                      Confirm
                    </button>{' '}
                    <button onClick={() => setConfirm(null)}>Cancel</button>
                  </>
                ) : (
                  <button
                    onClick={() => setConfirm(m.ministry)}
                    title={pc < x.changeCost ? `Needs ${x.changeCost} political capital` : ''}
                    data-testid={`replace-${m.ministry}`}
                  >
                    Replace ({x.changeCost} PC)
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
