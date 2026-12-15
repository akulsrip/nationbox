import { DAYS_PER_TICK } from '../core/calendar';
import { approach, clamp, clamp01 } from '../core/math';
import type { Content } from '../content/types';
import type { GameState, Nation } from '../state/types';
import { buildingUpkeep } from './construction';
import { bondRate, serviceDebt } from './debt';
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

  // Revenue in, upkeep out. Unpaid upkeep makes the military industry rot.
  r.treasury += revenue * dt;
  // The market may have spent this tick's income in advance; building upkeep is paid now.
  r.treasury = Math.max(0, r.treasury - buildingUpkeep(state, nation, content) * dt);
  const upkeepDue = upkeep * dt;
  const upkeepPaid = Math.min(r.treasury, upkeepDue);
  r.treasury -= upkeepPaid;
  const shortfall = upkeepDue > 0 ? 1 - upkeepPaid / upkeepDue : 0;
  r.industry.military -= r.industry.military * shortfall * 0.5 * dt * 12;

  // Bond interest comes before discretionary spending.
  serviceDebt(state, nation, dt, content);
  const interest = nation.debt.principal * bondRate(state, nation, content);

  // Discretionary spending: share of surplus plus drawdown of treasury above the reserve.
  // Net import spending was already paid in the market this tick, so it is not spent twice.
  const importOutlay = Math.max(0, -nation.lastTick.trade.balance);
  const surplus = Math.max(0, revenue - upkeep - importOutlay - interest);
  const reserve = revenue * e.reserveYearsOfRevenue;
  const drawdown = Math.max(0, r.treasury - reserve) * e.reserveDrawdown;
  const spending = Math.min(r.treasury, (surplus * (1 - e.savingsShare) + drawdown) * dt);
  r.treasury -= spending;

  const budget = nation.policy.budget;
  const militarySpend = spending * budget.military;
  // Infrastructure money builds civilian industry and extraction capacity (resources system).
  const infraTotal = spending * budget.infrastructure;
  const xr = content.balance.resources;
  const extractionSpend = infraTotal * xr.extractionShareOfInfrastructure;
  const infraSpend = infraTotal - extractionSpend;
  const welfareSpend = spending * budget.welfare;
  const researchSpend = spending * budget.research;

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
