import {
  OWNERSHIP_LEVELS,
  SECTORS,
  cannotSetOwnership,
  defaultContent,
  economyStateShare,
  stepPrice,
} from '@nationbox/sim';
import type { GameState, OwnershipLevel, Sector } from '@nationbox/sim';
import { money } from '../format';
import type { PanelProps } from './types';

const LABEL: Record<Sector, string> = {
  agriculture: 'Agriculture',
  extraction: 'Extraction (mines, wells)',
  industry: 'Industry',
};
const LEVEL_LABEL: Record<OwnershipLevel, string> = {
  private: 'Private',
  mixed: 'Mixed',
  state: 'State-owned',
};

/** Nationalise or privatise a sector, one step at a time. */
export function OwnershipPanel({ snap, map, nation, act }: PanelProps) {
  const gs: GameState = { ...snap, map };
  const o = defaultContent.balance.ownership;
  return (
    <>
      <p className="muted">
        State ownership sends {Math.round(o.stateProfit * 100)}% of a sector's output to the
        treasury and speeds military build-up in war, but loses efficiency and angers business.
        Privatising brings cash and efficiency but angers workers. Each step costs{' '}
        {o.politicalCapitalCost} political capital; sectors then wait {o.cooldownYears} years. State
        share of the economy: {Math.round(economyStateShare(nation, defaultContent) * 100)}%.
      </p>
      <table className="table" data-testid="ownership-table">
        <thead>
          <tr>
            <th>Sector</th>
            <th>Owner</th>
            <th>Change</th>
          </tr>
        </thead>
        <tbody>
          {SECTORS.map((s) => (
            <tr key={s}>
              <td>{LABEL[s]}</td>
              <td>{LEVEL_LABEL[nation.ownership[s].level]}</td>
              <td>
                {OWNERSHIP_LEVELS.map((l) => {
                  const why = cannotSetOwnership(gs, nation, s, l, defaultContent);
                  if (l === nation.ownership[s].level) return null;
                  const up =
                    OWNERSHIP_LEVELS.indexOf(l) >
                    OWNERSHIP_LEVELS.indexOf(nation.ownership[s].level);
                  const price = stepPrice(nation, s, defaultContent);
                  return (
                    <button
                      key={l}
                      type="button"
                      disabled={why !== null}
                      title={why ?? ''}
                      onClick={() =>
                        act({ type: 'setOwnership', nationId: nation.id, sector: s, level: l })
                      }
                      data-testid={`own-${s}-${l}`}
                    >
                      {LEVEL_LABEL[l]} (
                      {up ? `pay ${money(price)}` : `get ${money(price * o.saleShare)}`})
                    </button>
                  );
                })}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
