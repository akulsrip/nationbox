import type { Content } from '../content/types';
import type { BudgetShares, GameState, Nation } from '../state/types';
import { BUDGET_CATEGORIES } from '../state/types';
import type { Action } from './types';

export type ActionResult = { ok: true } | { ok: false; reason: string };

/** Validate and apply one action to a (mutable, already cloned) state. */
export function applyAction(state: GameState, action: Action, content: Content): ActionResult {
  const nation = state.nations.find((n) => n.id === action.nationId);
  if (!nation) return { ok: false, reason: `unknown nation ${action.nationId}` };
  switch (action.type) {
    case 'setBudget':
      return setBudget(nation, action.budget, content);
    case 'setTaxRate':
      return setTaxRate(nation, action.taxRate, content);
  }
}

function spendPoliticalCapital(nation: Nation, cost: number): ActionResult {
  if (nation.resources.politicalCapital < cost) {
    return { ok: false, reason: `needs ${cost} political capital` };
  }
  nation.resources.politicalCapital -= cost;
  return { ok: true };
}

function setBudget(nation: Nation, budget: BudgetShares, content: Content): ActionResult {
  let total = 0;
  for (const c of BUDGET_CATEGORIES) {
    const v = budget[c];
    if (!Number.isFinite(v) || v < 0) return { ok: false, reason: `invalid ${c} share ${v}` };
    total += v;
  }
  if (Math.abs(total - 1) > 1e-6) return { ok: false, reason: `budget shares sum to ${total}` };
  const paid = spendPoliticalCapital(nation, content.balance.politics.budgetChangeCost);
  if (!paid.ok) return paid;
  nation.policy.budget = {
    military: budget.military / total,
    welfare: budget.welfare / total,
    infrastructure: budget.infrastructure / total,
  };
  return { ok: true };
}

function setTaxRate(nation: Nation, taxRate: number, content: Content): ActionResult {
  const { minTaxRate, maxTaxRate } = content.balance.economy;
  if (!Number.isFinite(taxRate) || taxRate < minTaxRate || taxRate > maxTaxRate) {
    return { ok: false, reason: `tax rate ${taxRate} outside ${minTaxRate}..${maxTaxRate}` };
  }
  const paid = spendPoliticalCapital(nation, content.balance.politics.taxChangeCost);
  if (!paid.ok) return paid;
  nation.policy.taxRate = taxRate;
  return { ok: true };
}
