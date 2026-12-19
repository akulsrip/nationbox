import { DAYS_PER_TICK } from '../core/calendar';
import { approach, clamp, clamp01 } from '../core/math';
import type { Content } from '../content/types';
import type { GameState, Nation } from '../state/types';
import { buildingUpkeep } from './construction';
import { borrowRoom, serviceDebt } from './debt';
import { earned, paid } from './cash';
import { ownershipEfficiency, requisition, stateProfit } from './ownership';
import { skillEffect } from './ministers';
import { techMultiplier } from './research';

/** Fraction of a year covered by one tick. */
export function yearsPerTick(state: Pick<GameState, 'config'>): number {
  return DAYS_PER_TICK[state.config.tickLength] / 365;
}

/** Share of the workforce under arms (placeholder: tied to military industry). */
export function conscriptionShare(nation: Nation, content: Content): number {
  const e = content.balance.economy;
  const mobilised = nation.resources.industry.military * e.manpowerPerMilitaryIndustry;
  return clamp01(mobilised / (nation.population * e.workforceShare));
}

/** Annual economic output (placeholder production function). */
export function annualOutput(nation: Nation, content: Content): number {
  const e = content.balance.economy;
  const labour = Math.max(e.minLabourFactor, 1 - conscriptionShare(nation, content));
  const stabilityFactor = 0.6 + 0.4 * nation.resources.stability;
  const inputs = nation.lastTick.resources.civilianFactor;
  return (
    (1 + skillEffect(nation, 'industry', content)) *
    (1 + nation.lawEffects.output) *
    ownershipEfficiency(nation, content) *
    techMultiplier(nation, 'civilianOutput', content) *
    nation.resources.industry.civilian *
    e.outputPerCivilianIndustry *
    labour *
    stabilityFactor *
    inputs
  );
}

/**
 * PLACEHOLDER economy for one nation and one tick. Mutates `nation` (the caller owns a clone).
 * Flow: tax revenue in, military upkeep out, then part of the surplus and of any treasury above a
 * reserve is spent according to the budget shares. Military spending builds military industry,
 * infrastructure builds civilian industry, welfare feeds `welfareEffect`.
 */
export function updateEconomy(state: GameState, nation: Nation, content: Content): void {
  const e = content.balance.economy;
  const dt = yearsPerTick(state);
  const r = nation.resources;

  const output = annualOutput(nation, content);
  const revenue =
    output *
      nation.policy.taxRate *
      (1 + skillEffect(nation, 'finance', content)) *
      (1 + nation.lawEffects.revenue) +
    stateProfit(nation, output, content);
  const upkeep = r.industry.military * e.militaryUpkeep;
  const profit = stateProfit(nation, output, content);

  // Revenue in, upkeep out. Unpaid upkeep makes the military industry rot.
  r.treasury += revenue * dt;
  earned(nation, 'taxes', (revenue - profit) * dt);
  earned(nation, 'stateProfit', profit * dt);
  // The market may have spent this tick's income in advance; building upkeep is paid now.
  const buildingsPaid = Math.min(r.treasury, buildingUpkeep(state, nation, content) * dt);
  r.treasury -= buildingsPaid;
  paid(nation, 'buildings', buildingsPaid);
  const upkeepDue = upkeep * dt;
  const upkeepPaid = Math.min(r.treasury, upkeepDue);
  r.treasury -= upkeepPaid;
  paid(nation, 'militaryUpkeep', upkeepPaid);
  const shortfall = upkeepDue > 0 ? 1 - upkeepPaid / upkeepDue : 0;
  r.industry.military -= r.industry.military * shortfall * 0.5 * dt * 12;

  // Bond interest comes before the budget lines.
  const beforeInterest = r.treasury;
  serviceDebt(state, nation, dt, content);
  paid(nation, 'interest', Math.max(0, beforeInterest - r.treasury));

  // The explicit budget: every line is a share of revenue and is spent exactly (no automatic
  // spending of a surplus, no automatic drawdown). Short of money, bonds are sold if the rating
  // allows, and only then are all lines cut in proportion.
  const budget = nation.policy.budget;
  const want: Record<
    'military' | 'welfare' | 'infrastructure' | 'research' | 'intelligence',
    number
  > = {
    military: revenue * budget.military * dt,
    welfare: revenue * budget.welfare * dt,
    infrastructure: revenue * budget.infrastructure * dt,
    research: revenue * budget.research * dt,
    intelligence: revenue * nation.intel.share * dt,
  };
  const total =
    want.military + want.welfare + want.infrastructure + want.research + want.intelligence;
  let scale = 1;
  if (total > r.treasury + 1e-9) {
    const gap = total - r.treasury;
    const room = nation.debt.closedUntil > state.tick ? 0 : borrowRoom(state, nation, content);
    const loan = Math.min(gap, room);
    if (loan > 1e-6) {
      nation.debt.principal += loan;
      r.treasury += loan;
      const prev = nation.cash.autoBond;
      const recent = prev !== null && (state.tick - prev.tick) * dt <= 0.25;
      nation.cash.autoBond = { tick: state.tick, amount: (recent ? prev.amount : 0) + loan };
    }
    if (total > r.treasury + 1e-9) scale = Math.max(0, r.treasury) / total;
  }
  nation.cash.cut = 1 - scale;
  nation.cash.intelFunded = want.intelligence > 0 ? scale : 1;
  for (const line of Object.keys(want) as (keyof typeof want)[]) {
    const amount = want[line] * scale;
    r.treasury -= amount;
    paid(nation, line, amount);
  }
  const militarySpend = want.military * scale;
  const welfareSpend = want.welfare * scale;
  const researchSpend = want.research * scale;
  const spending = militarySpend + welfareSpend + researchSpend + want.infrastructure * scale;
  // Infrastructure money builds civilian industry and extraction capacity (resources system).
  const infraTotal = want.infrastructure * scale;
  const xr = content.balance.resources;
  const extractionSpend = infraTotal * xr.extractionShareOfInfrastructure;
  const infraSpend = infraTotal - extractionSpend;

  // Industry growth and depreciation.
  const civCap = nation.population * e.civilianCapPerMillionPeople;
  const room = clamp01(1 - r.industry.civilian / civCap);
  r.industry.civilian +=
    infraSpend * e.civilianGrowthPerMoney * room -
    r.industry.civilian * e.civilianDepreciation * dt;
  r.industry.military +=
    militarySpend *
      e.militaryGrowthPerMoney *
      nation.lastTick.resources.militaryFactor *
      requisition(state, nation, content) *
      (1 + skillEffect(nation, 'defence', content)) -
    r.industry.military * e.militaryDepreciation * dt;
  nation.extraction = Math.max(
    0,
    nation.extraction +
      extractionSpend * xr.extractionGrowthPerMoney -
      nation.extraction * xr.extractionDepreciation * dt,
  );
  r.industry.civilian = Math.max(0, r.industry.civilian);
  r.industry.military = Math.max(0, r.industry.military);

  // Manpower: pool refills toward what the population can supply, minus those under arms.
  const mobilised = r.industry.military * e.manpowerPerMilitaryIndustry;
  const manpowerTarget = Math.max(
    0,
    nation.population * e.conscriptableShare * (1 + nation.lawEffects.manpower) - mobilised,
  );
  r.manpower = approach(r.manpower, manpowerTarget, dt);

  // Population.
  // Hunger slows growth, more than proportionally (placeholder: harsher effects are planned for later).
  const food = nation.lastTick.resources.satisfaction.food;
  const growth =
    (e.populationGrowth + e.populationGrowthPerStability * (r.stability - 0.5)) * food * food;
  nation.population = Math.max(0.1, nation.population * (1 + growth * dt));

  const welfareEffect = clamp01(
    (welfareSpend / dt / (nation.population * e.welfareReferencePerMillion)) *
      (1 + nation.lawEffects.welfare),
  );

  nation.lastTick = {
    ...nation.lastTick,
    output,
    revenue,
    upkeep,
    spending: spending / dt,
    researchSpend: researchSpend / dt,
    welfareEffect,
  };
}

/** Political capital regenerates by government type, up to a cap. */
export function updatePoliticalCapital(state: GameState, nation: Nation, content: Content): void {
  const gov = content.governments[nation.government].politicalCapitalPerYear;
  const dt = yearsPerTick(state);
  const gain =
    (gov.base +
      gov.perStability * nation.resources.stability +
      gov.perMandate * nation.parliament.mandate +
      nation.lawEffects.politicalCapital) *
    dt;
  const p = content.balance.politics;
  const held = nation.resources.politicalCapital;
  const bleed = Math.max(0, held - p.politicalCapitalComfort) * p.politicalCapitalBleedPerYear * dt;
  nation.resources.politicalCapital = clamp(
    held + gain - bleed,
    0,
    content.balance.politics.maxPoliticalCapital,
  );
}
