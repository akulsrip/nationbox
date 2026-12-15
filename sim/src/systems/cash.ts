import type { Content } from '../content/types';
import type { CashExpenseKey, CashIncomeKey, CashLedger, GameState, Nation } from '../state/types';
import { CASH_EXPENSE, CASH_INCOME } from '../state/types';
import { yearsPerTick } from './economy';

/**
 * One place for "where does the money go". Systems add this tick's regular income and expenses to
 * `nation.cash.tick`; at the end of the tick `foldCash` compares the treasury with last tick's,
 * books whatever is left over as "other" (decrees, events, laws, loans, bonds, one-off deals) and
 * smooths everything into yearly figures that the UI and the AI read.
 */

function zeroed<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
}

export function newLedger(treasury: number): CashLedger {
  return {
    income: zeroed(CASH_INCOME),
    expense: zeroed(CASH_EXPENSE),
    tick: { income: zeroed(CASH_INCOME), expense: zeroed(CASH_EXPENSE) },
    lastEnd: treasury,
    cut: 0,
    autoBond: null,
    intelFunded: 1,
  };
}

export function earned(nation: Nation, key: CashIncomeKey, amount: number): void {
  nation.cash.tick.income[key] += amount;
}

export function paid(nation: Nation, key: CashExpenseKey, amount: number): void {
  nation.cash.tick.expense[key] += amount;
}

export function totalIncome(ledger: CashLedger): number {
  return CASH_INCOME.reduce((a, k) => a + ledger.income[k], 0);
}

export function totalExpense(ledger: CashLedger): number {
  return CASH_EXPENSE.reduce((a, k) => a + ledger.expense[k], 0);
}

/** Net money per year (income minus expenses), smoothed. */
export function netPerYear(ledger: CashLedger): number {
  return totalIncome(ledger) - totalExpense(ledger);
}

/** Months until the treasury is empty at the current net, or null when it is not shrinking. */
export function monthsUntilEmpty(nation: Nation): number | null {
  const net = netPerYear(nation.cash);
  if (net >= -1e-9) return null;
  return (nation.resources.treasury / -net) * 12;
}

/** Close the tick's books: book the leftover, smooth, reset. Call once per nation, last. */
export function foldCash(state: GameState, nation: Nation, content: Content): void {
  const ledger = nation.cash;
  const dt = yearsPerTick(state);
  // Rounding dust from paying exactly the whole treasury must not read as debt.
  if (nation.resources.treasury < 0 && nation.resources.treasury > -1e-6)
    nation.resources.treasury = 0;
  const tick = ledger.tick;
  const regular =
    CASH_INCOME.filter((k) => k !== 'other').reduce((a, k) => a + tick.income[k], 0) -
    CASH_EXPENSE.filter((k) => k !== 'other').reduce((a, k) => a + tick.expense[k], 0);
  const left = nation.resources.treasury - ledger.lastEnd - regular;
  tick.income.other = Math.max(0, left);
  tick.expense.other = Math.max(0, -left);
  const k = Math.min(1, dt / content.balance.economy.cashMemoryYears);
  for (const key of CASH_INCOME) {
    ledger.income[key] += (tick.income[key] / dt - ledger.income[key]) * k;
    tick.income[key] = 0;
  }
  for (const key of CASH_EXPENSE) {
    ledger.expense[key] += (tick.expense[key] / dt - ledger.expense[key]) * k;
    tick.expense[key] = 0;
  }
  ledger.lastEnd = nation.resources.treasury;
}
