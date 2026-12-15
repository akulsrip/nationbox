import { clamp } from '../core/math';
import { liveNations } from './annex';
import type { Content } from '../content/types';
import type { GameState, Nation, NationId, War } from '../state/types';
import { yearsPerTick } from './economy';
import { techMultiplier } from './research';

/**
 * PLACEHOLDER air, naval and occupation rules (see docs/war.md, `balance.war.air`, `.navy`,
 * `.occupation`): air and naval strength follow military industry; air superiority helps the
 * fronts or lets bombers cut enemy industry; a stronger navy blockades enemy sea trade;
 * occupied provinces breed partisan resistance that thins the occupier's supply.
 */

export const isCoastal = (state: Pick<GameState, 'map'>, nation: Nation): boolean =>
  nation.provinces.some((id) => state.map.provinces[id]?.coastal);

/** The attacker's share of the combined air power of two nations, 0..1 (0.5 when neither has any). */
export function airShare(a: Nation, b: Nation, content: Content): number {
  const x = a.air * techMultiplier(a, 'attack', content) * techMultiplier(a, 'airPower', content);
  const y = b.air * techMultiplier(b, 'attack', content) * techMultiplier(b, 'airPower', content);
  return x + y > 1e-9 ? x / (x + y) : 0.5;
}

/** Air and navy follow military industry (and a higher target at war); bombing damage heals. */
export function updateFleets(state: GameState, nation: Nation, content: Content): void {
  const w = content.balance.war;
  const dt = yearsPerTick(state);
  const atWar = state.wars.some((x) => x.attacker === nation.id || x.defender === nation.id);
  const boost = atWar ? 1 + w.mobilisationTargetBonus : 1;
  const military = nation.resources.industry.military;
  const coastal = isCoastal(state, nation);
  const grow = (have: number, target: number, cost: { ore: number; fuel: number }): number => {
    if (have > target) return have - (have - target) * Math.min(1, 0.2 * dt);
    let n = (target - have) * Math.min(1, w.buildRatePerYear * dt * (atWar ? 3 : 1));
    if (cost.ore > 0) n = Math.min(n, nation.stockpile.ore / cost.ore);
    if (cost.fuel > 0) n = Math.min(n, nation.stockpile.fuel / cost.fuel);
    if (!(n > 0)) return have;
    nation.stockpile.ore = Math.max(0, nation.stockpile.ore - n * cost.ore);
    nation.stockpile.fuel = Math.max(0, nation.stockpile.fuel - n * cost.fuel);
    return have + n;
  };
  nation.air = grow(
    nation.air,
    military * w.air.perMilitaryIndustry * boost * techMultiplier(nation, 'airPower', content),
    w.air,
  );
  nation.navy = grow(
    nation.navy,
    coastal
      ? military * w.navy.perMilitaryIndustry * boost * techMultiplier(nation, 'navyPower', content)
      : 0,
    w.navy,
  );
  nation.bombed = Math.max(0, nation.bombed - w.air.bombRecoveryPerYear * dt);
}

/** Each nation's blockade level this tick: how far an enemy navy has cut its sea trade. */
export function updateBlockades(state: GameState, content: Content): void {
  const w = content.balance.war.navy;
  for (const nation of liveNations(state)) {
    let level = 0;
    if (isCoastal(state, nation)) {
      for (const war of state.wars) {
        if (war.attacker !== nation.id && war.defender !== nation.id) continue;
        const enemyId = war.attacker === nation.id ? war.defender : war.attacker;
        const enemy = state.nations.find((n) => n.id === enemyId);
        if (!enemy || enemy.navy < w.minNavy) continue;
        const share = enemy.navy / (enemy.navy + nation.navy);
        level = Math.max(level, clamp((share - 0.5) * 2, 0, 1) * w.blockadeMaxEffect);
      }
    }
    nation.blockade = level;
  }
}

/** One combat round of the air and sea war inside `war` (k = rounds per week). */
export function airSeaRound(war: War, att: Nation, def: Nation, k: number, content: Content): void {
  const a = content.balance.war.air;
  const n = content.balance.war.navy;
  const attShare = airShare(att, def, content);
  for (const [nation, other, share, side] of [
    [att, def, attShare, 'attacker'],
    [def, att, 1 - attShare, 'defender'],
  ] as const) {
    const mission = war.orders[side].airMission;
    // Bombers hurt the enemy's industry while this side holds the sky.
    if (mission === 'bomb' && share > 0.5) {
      other.bombed = Math.min(
        a.maxBombed,
        other.bombed + a.bombDamagePerWeek * k * (share - 0.5) * 2,
      );
    }
    // Air forces wear each other down; bombing missions cost more.
    const exposure = 1 - share;
    nation.air *=
      1 -
      a.attritionPerWeek *
        k *
        (0.5 + exposure) *
        (mission === 'bomb' ? 1 + a.bombExtraAttrition : 1);
  }
  // Fleets wear each other down in proportion to the enemy's share.
  const total = att.navy + def.navy;
  if (total > 1e-9) {
    att.navy *= 1 - n.lossPerWeek * k * (def.navy / total);
    def.navy *= 1 - n.lossPerWeek * k * (att.navy / total);
  }
}

/** Mean partisan resistance in provinces held by `nation` (0 when it holds none), and how many. */
export function partisanLoad(
  state: Pick<GameState, 'provinceState'>,
  nation: NationId,
): { mean: number; held: number } {
  let sum = 0;
  let held = 0;
  for (const ps of state.provinceState) {
    if (ps.occupier !== nation) continue;
    held += 1;
    sum += ps.resistance;
  }
  return { mean: held > 0 ? sum / held : 0, held };
}

/** Resistance builds in occupied provinces (more against an alien culture, by policy) and fades otherwise. */
export function updateOccupation(state: GameState, content: Content): void {
  const o = content.balance.war.occupation;
  const dt = yearsPerTick(state);
  state.provinceState.forEach((ps, id) => {
    if (!ps.occupier) {
      ps.resistance = Math.max(0, ps.resistance - o.decayPerYear * dt);
      return;
    }
    const occupier = state.nations.find((n) => n.id === ps.occupier);
    const province = state.map.provinces[id];
    if (!occupier || !province) return;
    const alien = province.culture !== occupier.culture ? o.cultureBonus : 0;
    const rate = (o.resistancePerYear + alien) * o.policyResistance[occupier.occupationPolicy];
    ps.resistance = clamp(ps.resistance + rate * dt, 0, 1);
  });
}
