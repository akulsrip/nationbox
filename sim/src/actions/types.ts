import type { BudgetShares, NationId } from '../state/types';

/**
 * Everything a player or AI can do. Both use exactly the same actions and rules.
 * Discriminated by `type`; plain data so it can be logged, replayed or sent over a network.
 */
export type Action = SetBudgetAction | SetTaxRateAction;

export interface SetBudgetAction {
  type: 'setBudget';
  nationId: NationId;
  budget: BudgetShares;
}

export interface SetTaxRateAction {
  type: 'setTaxRate';
  nationId: NationId;
  taxRate: number;
}
