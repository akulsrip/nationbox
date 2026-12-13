import { useState } from 'react';
import { BUDGET_CATEGORIES, defaultContent } from '@nationbox/sim';
import type { BudgetShares } from '@nationbox/sim';
import { money, pct } from '../format';
import type { PanelProps } from './types';

const LABEL: Record<(typeof BUDGET_CATEGORIES)[number], string> = {
  military: 'Military',
  welfare: 'Welfare',
  infrastructure: 'Infrastructure',
  research: 'Research',
};
const HINT: Record<(typeof BUDGET_CATEGORIES)[number], string> = {
  military: 'Grows the army; costs welfare and growth.',
  welfare: 'Raises stability and faction approval.',
  infrastructure: 'Grows industry and extraction capacity.',
  research: 'Funds the four research branches.',
};

export function BudgetPanel({ nation, act }: PanelProps) {
  const { minTaxRate, maxTaxRate } = defaultContent.balance.economy;
  const { taxChangeCost, budgetChangeCost } = defaultContent.balance.politics;
  const pc = nation.resources.politicalCapital;
  const [tax, setTax] = useState(nation.policy.taxRate);
  const [raw, setRaw] = useState<BudgetShares>({ ...nation.policy.budget });
  const total = BUDGET_CATEGORIES.reduce((a, c) => a + raw[c], 0) || 1;
  const shares = Object.fromEntries(
    BUDGET_CATEGORIES.map((c) => [c, raw[c] / total]),
  ) as unknown as BudgetShares;
  const t = nation.lastTick;

  return (
    <div className="grid2">
      <div>
        <h3>Tax rate</h3>
        <p className="muted">
          Now {pct(nation.policy.taxRate)}. Higher tax means more revenue and less approval from
          business. Changing it costs {taxChangeCost} political capital (you have {pc.toFixed(1)}).
        </p>
        <input
          type="range"
          min={minTaxRate}
          max={maxTaxRate}
          step={0.01}
          value={tax}
          onChange={(e) => setTax(Number(e.target.value))}
          data-testid="tax-slider"
        />
        <span className="value">{pct(tax)}</span>
        <div>
          <button
            disabled={Math.abs(tax - nation.policy.taxRate) < 0.005 || pc < taxChangeCost}
            onClick={() => act({ type: 'setTaxRate', nationId: nation.id, taxRate: tax })}
            data-testid="apply-tax"
          >
            Set tax rate ({taxChangeCost} PC)
          </button>
        </div>
        <h3>This year</h3>
        <dl>
          <dt>Output</dt>
          <dd>{money(t.output)}</dd>
          <dt>Revenue</dt>
          <dd>{money(t.revenue)}</dd>
          <dt>Upkeep</dt>
          <dd>-{money(t.upkeep)}</dd>
          <dt>Spending</dt>
          <dd>-{money(t.spending)}</dd>
          <dt>Treasury</dt>
          <dd>{money(nation.resources.treasury)}</dd>
        </dl>
      </div>
      <div>
        <h3>Budget shares</h3>
        <p className="muted">
          How discretionary spending is split. Shares are rescaled to add up to 100%. Changing the
          split costs {budgetChangeCost} political capital.
        </p>
        {BUDGET_CATEGORIES.map((c) => (
          <label key={c} className="slider" title={HINT[c]}>
            <span>{LABEL[c]}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={raw[c]}
              onChange={(e) => setRaw({ ...raw, [c]: Number(e.target.value) })}
              data-testid={`budget-${c}`}
            />
            <span className="value">
              {pct(shares[c])} <span className="muted">(now {pct(nation.policy.budget[c])})</span>
            </span>
          </label>
        ))}
        <button
          disabled={pc < budgetChangeCost}
          onClick={() => act({ type: 'setBudget', nationId: nation.id, budget: shares })}
          data-testid="apply-budget"
        >
          Set budget ({budgetChangeCost} PC)
        </button>
      </div>
    </div>
  );
}
