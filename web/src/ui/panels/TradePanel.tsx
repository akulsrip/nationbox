import { TRADED, creditOf, debtOf, defaultContent } from '@nationbox/sim';
import { money, pct } from '../format';
import type { PanelProps } from './types';

/** World prices, import tariff, and trade credit (what we owe and what we are owed). */
export function TradePanel({ snap, nation, act }: PanelProps) {
  const m = defaultContent.balance.market;
  const pc = nation.resources.politicalCapital;
  const nameOf = (id: string): string => snap.nations.find((n) => n.id === id)?.name ?? id;
  const owed = snap.loans.filter((l) => l.borrower === nation.id);
  const lent = snap.loans.filter((l) => l.lender === nation.id);
  const setTariff = (rate: number) =>
    act({ type: 'setTariff', nationId: nation.id, rate: Math.round(rate * 100) / 100 });
  return (
    <>
      <h4>World prices</h4>
      <table data-testid="prices">
        <tbody>
          {TRADED.map((r) => (
            <tr key={r}>
              <td>{r}</td>
              <td>{snap.market.price[r].toFixed(2)}</td>
              <td className="muted">base {m.basePrice[r]}</td>
              <td className="muted">
                imports {nation.lastTick.trade.imports[r].toFixed(1)}, exports{' '}
                {nation.lastTick.trade.exports[r].toFixed(1)}, dependence{' '}
                {pct(nation.lastTick.trade.dependence[r])}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4>Import tariff</h4>
      <p className="muted">
        A tariff pays into the treasury but cuts the amount imported and makes exporting partners
        like you less. Raising it costs {m.tariffCost} political capital; lowering is free.
      </p>
      <p data-testid="tariff">
        Tariff: {pct(nation.tariff)}{' '}
        <button
          disabled={nation.tariff <= 0}
          onClick={() => setTariff(Math.max(0, nation.tariff - 0.1))}
          data-testid="tariff-down"
        >
          Lower
        </button>{' '}
        <button
          disabled={nation.tariff >= m.maxTariff || pc < m.tariffCost}
          onClick={() => setTariff(Math.min(m.maxTariff, nation.tariff + 0.1))}
          data-testid="tariff-up"
        >
          Raise
        </button>
      </p>
      <h4>Trade credit</h4>
      <p className="muted">
        A buyer short of cash may buy on credit from a seller that trusts it, up to{' '}
        {pct(m.creditLimitYears)} of a year's revenue, at {pct(m.interestPerYear)} a year. A
        borrower that keeps missing payments defaults and loses trust.
      </p>
      <p data-testid="credit">
        You owe {money(debtOf(snap, nation.id))}; you are owed {money(creditOf(snap, nation.id))}.
      </p>
      {owed.map((l) => (
        <p key={`o${l.lender}`}>
          You owe {nameOf(l.lender)} {money(l.balance)}
          {l.missedYears > 0 ? ` (behind by ${l.missedYears.toFixed(1)} years)` : ''}
        </p>
      ))}
      {lent.map((l) => (
        <p key={`l${l.borrower}`}>
          {nameOf(l.borrower)} owes you {money(l.balance)}
        </p>
      ))}
    </>
  );
}
