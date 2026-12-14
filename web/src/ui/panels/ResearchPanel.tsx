import { useState } from 'react';
import { BRANCH_IDS, defaultContent } from '@nationbox/sim';
import type { BranchId } from '@nationbox/sim';
import { num, pct } from '../format';
import type { PanelProps } from './types';

const BRANCH_LABEL: Record<BranchId, string> = {
  agriculture: 'Agriculture',
  industry: 'Industry',
  extraction: 'Extraction',
  science: 'Science',
  military: 'Military',
  air: 'Air',
  naval: 'Naval',
  nuclear: 'Nuclear',
};

export function ResearchPanel({ nation, view, act }: PanelProps) {
  const cost = defaultContent.balance.research.priorityChangeCost;
  const pc = nation.resources.politicalCapital;
  const [raw, setRaw] = useState<Record<BranchId, number>>({ ...nation.research.priorities });
  const total = BRANCH_IDS.reduce((a, b) => a + raw[b], 0) || 1;
  const techs = defaultContent.techs.filter((t) => nation.research.techs.includes(t.id));
  return (
    <div className="grid2">
      <div>
        <h3>Priorities</h3>
        <p className="muted">
          How research points are split over the branches (rescaled to 100%). Spending on research
          comes from the budget. Changing priorities costs {cost} political capital.
        </p>
        {BRANCH_IDS.map((b) => {
          const info = view.research.find((r) => r.branch === b);
          return (
            <label key={b} className="slider">
              <span>{BRANCH_LABEL[b]}</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={raw[b]}
                onChange={(e) => setRaw({ ...raw, [b]: Number(e.target.value) })}
                data-testid={`priority-${b}`}
              />
              <span className="value">
                {pct(raw[b] / total)}{' '}
                <span className="muted">(now {pct(nation.research.priorities[b])})</span>
              </span>
              <span className="muted wide">
                {info?.next
                  ? `Next: ${info.next} (${num(info.progress, 0)} of ${num(info.cost, 0)} points)`
                  : 'Branch complete'}
              </span>
            </label>
          );
        })}
        <button
          disabled={pc < cost}
          onClick={() =>
            act({
              type: 'setResearchPriorities',
              nationId: nation.id,
              priorities: raw,
            })
          }
          data-testid="apply-research"
        >
          Set priorities ({cost} PC)
        </button>
      </div>
      <div>
        <h3>
          Known techs ({techs.length} of {defaultContent.techs.length})
        </h3>
        <ul className="plain">
          {techs.map((t) => (
            <li key={t.id}>
              {t.label}{' '}
              <span className="muted">
                ({BRANCH_LABEL[t.branch]}, {t.historicalYear})
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
