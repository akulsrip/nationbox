import type { BudgetShares, NationId } from '../state/types';

/**
 * Everything a player or AI can do. Both use exactly the same actions and rules.
 * Discriminated by `type`; plain data so it can be logged, replayed or sent over a network.
 */
export type Action =
  | SetBudgetAction
  | SetTaxRateAction
  | ProposeTradeDealAction
  | SetEmbargoAction
  | SetTitlePresetAction;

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

/** PLACEHOLDER: accepted automatically if tension is low enough; real negotiation comes with diplomacy. */
export interface ProposeTradeDealAction {
  type: 'proposeTradeDeal';
  nationId: NationId;
  target: NationId;
}

/** Impose (on) or lift (off) an embargo against a neighbour. Only the imposer can lift it. */
export interface SetEmbargoAction {
  type: 'setEmbargo';
  nationId: NationId;
  target: NationId;
  on: boolean;
}

/** Change what the nation calls its state and offices. Free: titles are cosmetic. */
export interface SetTitlePresetAction {
  type: 'setTitlePreset';
  nationId: NationId;
  preset: string;
}
