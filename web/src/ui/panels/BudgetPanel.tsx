import { useState } from 'react';
import {
  BUDGET_CATEGORIES,
  CASH_EXPENSE,
  CASH_INCOME,
  bondRate,
  borrowRoom,
  creditRating,
  defaultContent,
  monthsUntilEmpty,
  netPerYear,
  totalExpense,
  totalIncome,
} from '@nationbox/sim';
import type { BudgetShares, CashExpenseKey, CashIncomeKey } from '@nationbox/sim';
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

const INCOME_LABEL: Record<CashIncomeKey, [string, string]> = {
  taxes: ['Taxes', 'Revenue from the tax rate on output.'],
  stateProfit: ['State enterprises', 'Profit from state-owned sectors.'],
  exports: [
    'Export sales',
    'Money earned selling goods and resources abroad (market and supply contracts).',
  ],
  tariffs: ['Tariffs', 'Your import tariff, paid by importers into the treasury.'],
  other: [
    'Other income',
    'Bond sales, privatisation, loans repaid to you, events and anything else that is not a regular line.',
  ],
};
const EXPENSE_LABEL: Record<CashExpenseKey, [string, string]> = {
  military: ['Military', 'Budget line: grows the army.'],
  welfare: ['Welfare', 'Budget line: raises stability and approval.'],
  infrastructure: ['Infrastructure', 'Budget line: grows industry and extraction.'],
  research: ['Research', 'Budget line: funds the research branches.'],
  intelligence: ['Intelligence', 'Budget line: the agency (see the Intelligence panel).'],
  militaryUpkeep: ['Military upkeep', 'The price of the army you already have.'],
  buildings: ['Building upkeep', 'Yearly upkeep of every farm, mine and factory level.'],
  imports: ['Import purchases', 'Money paid for goods and resources bought abroad.'],
  interest: ['Bond interest', 'Interest on government bonds.'],
  construction: ['Construction', 'Prices paid up front for new building levels.'],
  other: [
    'Other payments',
    'Decrees, covert operations, events, laws, tribute, loan repayments, bond repayments and anything else that is not a regular line.',
  ],
};

export function BudgetPanel({ snap, nation, act }: PanelProps) {
  const { minTaxRate, maxTaxRate, maxBudgetTotal } = defaultContent.balance.economy;
  const { taxChangeCost, budgetChangeCost } = defaultContent.balance.politics;
  const intelCfg = defaultContent.balance.intel;
  const pc = nation.resources.politicalCapital;
  const [tax, setTax] = useState(nation.policy.taxRate);
  const [raw, setRaw] = useState<BudgetShares>({ ...nation.policy.budget });
  const [intel, setIntel] = useState(nation.intel.share);
  const lines = BUDGET_CATEGORIES.reduce((a, c) => a + raw[c], 0) + intel;
  const t = nation.lastTick;
  const cash = nation.cash;
  const net = netPerYear(cash);
  const months = monthsUntilEmpty(nation);
  const rating = creditRating(snap, nation, defaultContent);
  const rate = bondRate(snap, nation, defaultContent);
  const room = borrowRoom(snap, nation, defaultContent);
  const closed = nation.debt.closedUntil > snap.tick;
  const budgetChanged = BUDGET_CATEGORIES.some(
    (c) => Math.abs(raw[c] - nation.policy.budget[c]) > 0.0005,
  );
  const intelChanged = Math.abs(intel - nation.intel.share) > 0.0005;
  const fixedLines = BUDGET_CATEGORIES.reduce((a, c) => a + raw[c], 0);
  const cost =
    (budgetChanged ? budgetChangeCost : 0) + (intelChanged ? intelCfg.shareChangeCost : 0);
  const row = (label: string, hint: string, value: number, sign: 1 | -1) => (
    <tr key={label} title={hint}>
      <td>{label}</td>
      <td className="num">
        {sign < 0 && value > 0.05 ? '-' : ''}
        {money(value)}
      </td>
    </tr>
  );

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
        <h3>Where the money goes (per year)</h3>
        <table data-testid="cashflow">
          <tbody>
            <tr>
              <th colSpan={2}>Income</th>
            </tr>
            {CASH_INCOME.map((k) => row(INCOME_LABEL[k][0], INCOME_LABEL[k][1], cash.income[k], 1))}
            <tr>
              <th>Total income</th>
              <td className="num">{money(totalIncome(cash))}</td>
            </tr>
            <tr>
              <th colSpan={2}>Expenses</th>
            </tr>
            {CASH_EXPENSE.map((k) =>
              row(EXPENSE_LABEL[k][0], EXPENSE_LABEL[k][1], cash.expense[k], -1),
            )}
            <tr>
              <th>Total expenses</th>
              <td className="num">-{money(totalExpense(cash))}</td>
            </tr>
            <tr title="Income minus expenses, smoothed over about a year.">
              <th>Net</th>
              <td className={`num ${net < 0 ? 'neg' : 'pos'}`} data-testid="cash-net">
                {net < 0 ? '-' : '+'}
                {money(Math.abs(net))}
              </td>
            </tr>
          </tbody>
        </table>
        <p className={net < 0 ? 'neg' : 'muted'} data-testid="cash-note">
          Treasury {money(nation.resources.treasury)}
          {months !== null
            ? ` · empty in about ${months < 24 ? `${months.toFixed(0)} months` : `${(months / 12).toFixed(1)} years`} at this rate`
            : ''}
          {cash.cut > 0.01 ? ` · budget lines cut by ${pct(cash.cut)} for lack of money` : ''}
          {cash.autoBond && snap.tick - cash.autoBond.tick < 90
            ? ` · bonds sold to cover the budget (${money(cash.autoBond.amount)})`
            : ''}
        </p>
        <p className="muted">
          Output {money(t.output)}, revenue {money(t.revenue)} a year. Figures are smoothed over
          about a year, so a one-off payment shows up as a share of the year.
        </p>
      </div>
      <div>
        <h3>Budget lines</h3>
        <p className="muted">
          Each line is a share of revenue and is spent exactly. The lines may add up to less than
          100% (you save the rest) or more (you run a deficit: the treasury pays, then bonds are
          sold if the rating allows, then every line is cut). Changing the lines costs{' '}
          {budgetChangeCost} political capital; the agency, {intelCfg.shareChangeCost}.
        </p>
        {BUDGET_CATEGORIES.map((c) => (
          <label key={c} className="slider" title={HINT[c]}>
            <span>{LABEL[c]}</span>
            <input
              type="range"
              min={0}
              max={0.6}
              step={0.01}
              value={raw[c]}
              onChange={(e) => setRaw({ ...raw, [c]: Number(e.target.value) })}
              data-testid={`budget-${c}`}
            />
            <span className="value">
              {pct(raw[c])} <span className="muted">(now {pct(nation.policy.budget[c])})</span>
            </span>
          </label>
        ))}
        <label className="slider" title="The agency: agent networks, operations and secret police.">
          <span>Intelligence</span>
          <input
            type="range"
            min={0}
            max={intelCfg.maxShare}
            step={0.005}
            value={intel}
            onChange={(e) => setIntel(Number(e.target.value))}
            data-testid="budget-intelligence"
          />
          <span className="value">
            {pct(intel)} <span className="muted">(now {pct(nation.intel.share)})</span>
          </span>
        </label>
        <p className={lines > 1 ? 'neg' : 'muted'} data-testid="budget-total">
          Lines add up to {pct(lines)} of revenue:{' '}
          {lines <= 1 ? `${pct(1 - lines)} is saved` : `a deficit of ${pct(lines - 1)}`} (before
          upkeep, imports and interest).
        </p>
        <button
          disabled={
            (!budgetChanged && !intelChanged) || pc < cost || fixedLines > maxBudgetTotal + 1e-9
          }
          onClick={() => {
            if (budgetChanged) act({ type: 'setBudget', nationId: nation.id, budget: raw });
            if (intelChanged) {
              act({
                type: 'setIntel',
                nationId: nation.id,
                share: intel,
                focus: nation.intel.focus,
              });
            }
          }}
          data-testid="apply-budget"
        >
          Set budget ({cost} PC)
        </button>
      </div>
      <div data-testid="debt">
        <h3>Government debt</h3>
        <p className="muted">
          Bonds let you borrow now and pay interest later. The rating (A to D) comes from debt
          against a year of revenue, stability and war, and sets the interest rate and the limit.
          Two years of unpaid interest is a default: the debt is cut, trust falls and the bond
          market closes for years.
        </p>
        <p>
          Owed {money(nation.debt.principal)} · rating{' '}
          <strong data-testid="rating">{rating}</strong> · interest {pct(rate)} a year · can borrow{' '}
          {money(room)}
          {closed ? ' (bond market closed)' : ''}
        </p>
        <button
          disabled={room < 1}
          onClick={() =>
            act({
              type: 'issueBonds',
              nationId: nation.id,
              amount: Math.floor(Math.min(room, t.revenue * 0.25)),
            })
          }
          data-testid="borrow"
        >
          Borrow 25% of a year's revenue
        </button>{' '}
        <button
          disabled={nation.debt.principal < 1 || nation.resources.treasury < 1}
          onClick={() =>
            act({
              type: 'repayBonds',
              nationId: nation.id,
              amount: Math.floor(Math.min(nation.debt.principal, nation.resources.treasury)),
            })
          }
          data-testid="repay"
        >
          Repay what the treasury allows
        </button>
      </div>
    </div>
  );
}
