import { approach, clamp01 } from '../core/math';
import type { ApprovalDriver, Content } from '../content/types';
import type { GameState, Nation } from '../state/types';
import { lawApprovalBonus } from './laws';
import { visibleUnrest } from './cultures';
import { skillBalance } from './ministers';
import { conscriptionShare, yearsPerTick } from './economy';
import { occupiedShare, warsOf } from './war';
import { rebelStability } from './rebels';
import { ideologyApproval } from './ideology';
import { classOpinion } from './population';

/** Current values of every input a faction approval formula may use (see data/factions.json). */
export function approvalDrivers(nation: Nation, content: Content): Record<ApprovalDriver, number> {
  return {
    // Faction formulas were tuned on shares of the whole budget; the opening budget is the reference.
    militaryShare: nation.policy.budget.military / content.balance.economy.startBudgetTotal,
    welfareShare: nation.policy.budget.welfare / content.balance.economy.startBudgetTotal,
    infrastructureShare:
      nation.policy.budget.infrastructure / content.balance.economy.startBudgetTotal,
    taxRate: nation.policy.taxRate,
    welfareEffect: nation.lastTick.welfareEffect,
    tension: nation.lastTick.maxTension,
    stability: nation.resources.stability,
    conscription: conscriptionShare(nation, content),
    minorityUnrest: visibleUnrest(nation, content),
  };
}

/**
 * PLACEHOLDER politics for one nation and one tick: faction approval and power drift toward
 * targets, and stability and war support follow from the factions, policy and tension.
 */
export function updatePolitics(state: GameState, nation: Nation, content: Content): void {
  const p = content.balance.politics;
  const dt = yearsPerTick(state);
  const drivers = approvalDrivers(nation, content);
  const w = content.balance.war;
  const atWarNow = warsOf(state, nation.id).length > 0;

  // Faction approval.
  for (const faction of nation.factions) {
    const def = content.factions.find((f) => f.id === faction.id);
    if (!def) throw new Error(`Unknown faction ${faction.id}`);
    let target = def.approval.base;
    if (nation.cabinet.some((m) => m.faction === faction.id)) {
      target += content.balance.ministers.factionApproval;
    }
    target += lawApprovalBonus(nation, faction.id, content);
    if (faction.id === 'ideological') target += ideologyApproval(nation, content);
    for (const key of Object.keys(def.approval) as (ApprovalDriver | 'base')[]) {
      if (key === 'base') continue;
      target += (def.approval[key] ?? 0) * drivers[key];
    }
    const pop = classOpinion(nation, faction.id);
    if (pop !== null) {
      target =
        (1 - content.balance.population.factionBlend) * target +
        content.balance.population.factionBlend * pop;
    }
    faction.approval = approach(
      faction.approval,
      clamp01(target),
      p.factionApprovalAdjustRate * dt,
    );
  }

  // Faction power: the military grows with armament and tension; shares are renormalised.
  const militaryRatio =
    nation.resources.industry.military /
    Math.max(1e-9, nation.resources.industry.military + nation.resources.industry.civilian);
  const targets = nation.factions.map((f) => {
    const base = content.factions.find((d) => d.id === f.id)?.basePower ?? 0.2;
    return f.id === 'military'
      ? base *
          (1 +
            p.militaryPowerPerMilitaryRatio * militaryRatio * 5 +
            p.militaryPowerPerTension * drivers.tension +
            (atWarNow ? w.militaryPowerAtWar : 0))
      : base;
  });
  const targetTotal = targets.reduce((a, b) => a + b, 0);
  nation.factions.forEach((f, i) => {
    f.power = approach(f.power, (targets[i] ?? 0) / targetTotal, p.factionPowerAdjustRate * dt);
  });
  const powerTotal = nation.factions.reduce((a, f) => a + f.power, 0);
  for (const f of nation.factions) f.power /= powerTotal;

  // Stability.
  const satisfaction = nation.factions.reduce((a, f) => a + f.power * f.approval, 0);
  const excessTax = Math.max(0, nation.policy.taxRate - p.stabilityTaxThreshold);
  const stabilityTarget = clamp01(
    p.stabilityBase +
      p.stabilityPerFactionSatisfaction * satisfaction +
      p.stabilityPerWelfareEffect * drivers.welfareEffect +
      p.stabilityPerExcessTax * excessTax +
      p.stabilityPerTension * drivers.tension +
      p.stabilityPerFoodShortage * (1 - nation.lastTick.resources.satisfaction.food) +
      content.balance.cultures.stabilityPerUnrest * drivers.minorityUnrest +
      content.balance.ministers.interiorStability * skillBalance(nation, 'interior') +
      content.governments[nation.government].stabilityModifier +
      nation.lawEffects.stability +
      rebelStability(state, nation, content) +
      content.balance.resources.advanced.stabilityPerGoodsShortage *
        (1 - nation.lastTick.resources.satisfaction.goods) +
      (atWarNow
        ? w.stabilityPerOccupiedShare * occupiedShare(state, nation) +
          w.stabilityPerLowWarSupport * Math.max(0, 0.5 - nation.resources.warSupport)
        : 0),
  );
  nation.resources.stability = approach(
    nation.resources.stability,
    stabilityTarget,
    p.stabilityAdjustRate * dt,
  );

  // War support.
  const militaryApproval = nation.factions.find((f) => f.id === 'military')?.approval ?? 0;
  const warTarget = clamp01(
    p.warSupportBase +
      p.warSupportPerTension * drivers.tension +
      p.warSupportPerMilitaryApproval * militaryApproval,
  );
  nation.resources.warSupport = approach(
    nation.resources.warSupport,
    warTarget,
    p.warSupportAdjustRate * dt,
  );
}
