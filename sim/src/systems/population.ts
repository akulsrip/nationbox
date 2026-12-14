import { approach, clamp01 } from '../core/math';
import type { Content } from '../content/types';
import type { ClassId, GameState, Nation, PopulationState } from '../state/types';
import { CLASSES } from '../state/types';
import { economyStateShare } from './ownership';
import { yearsPerTick } from './economy';

/**
 * PLACEHOLDER population groups (data/balance.json "population"). Four classes and the regions
 * (provinces). Class shares follow industrialisation; living standard follows food, goods,
 * welfare, taxes and stability; opinion follows living standard and feeds faction approval.
 */

export function initialPopulation(): PopulationState {
  const c = (share: number) => ({ share, living: 0.5, opinion: 0.5 });
  return {
    classes: { workers: c(0.3), farmers: c(0.5), middle: c(0.16), elite: c(0.04) },
    regional: 0.5,
    poorest: null,
  };
}

/** How industrialised the nation is, 0..1 (civilian industry against what its people could sustain). */
function industrialisation(nation: Nation, content: Content): number {
  const cap = nation.population * content.balance.economy.civilianCapPerMillionPeople;
  return clamp01(nation.resources.industry.civilian / Math.max(1e-9, cap));
}

export function classTargets(nation: Nation, content: Content): Record<ClassId, number> {
  const p = content.balance.population;
  const i = industrialisation(nation, content);
  const farmers = Math.max(p.farmersMin, p.farmersBase - p.farmersPerIndustry * i);
  const middle = p.middleBase + p.middlePerIndustry * i;
  const elite = p.eliteShare;
  return { workers: Math.max(0.05, 1 - farmers - middle - elite), farmers, middle, elite };
}

/** Living standard of one province (its region): land health, buildings, rebels, occupation. */
export function provinceLiving(state: GameState, nation: Nation, id: number): number {
  const ps = state.provinceState[id];
  if (!ps) return 0.5;
  const built = (ps.build.farm + ps.build.mine + ps.build.factory) / 6;
  let v = 0.25 + 0.3 * ps.health.food + 0.2 * Math.min(1, built) + 0.15 * (1 - ps.rebels);
  v += 0.1 * nation.lastTick.resources.satisfaction.food;
  if (ps.occupier && ps.occupier !== nation.id) v -= 0.2;
  return clamp01(v);
}

/** The opinion a faction's class holds, or null for factions with no matching class. */
export function classOpinion(nation: Nation, faction: string): number | null {
  switch (faction) {
    case 'workers':
      return nation.pop.classes.workers.opinion;
    case 'business':
      return nation.pop.classes.elite.opinion;
    case 'ideological':
      return nation.pop.classes.middle.opinion;
    case 'regional':
      return nation.pop.regional;
    default:
      return null;
  }
}

export function livingOf(nation: Nation, id: ClassId, content: Content): number {
  const s = nation.lastTick.resources.satisfaction;
  const tax = nation.policy.taxRate;
  const taxComfort = 1 - Math.min(1, tax / content.balance.population.taxPain);
  const welfare = nation.lastTick.welfareEffect;
  const stability = nation.resources.stability;
  switch (id) {
    case 'workers':
      return clamp01(0.35 * s.food + 0.3 * s.goods + 0.25 * welfare + 0.1 * stability);
    case 'farmers':
      return clamp01(0.4 * s.food + 0.25 * s.goods + 0.2 * taxComfort + 0.15 * welfare);
    case 'middle':
      return clamp01(0.3 * s.goods + 0.25 * taxComfort + 0.25 * stability + 0.2 * s.food);
    default:
      return clamp01(
        0.9 -
          0.5 * Math.max(0, tax - 0.2) -
          0.4 * nation.lastTick.unrest -
          0.3 * economyStateShare(nation, content),
      );
  }
}

export function updateClasses(state: GameState, nation: Nation, content: Content): void {
  const p = content.balance.population;
  const dt = yearsPerTick(state);
  const targets = classTargets(nation, content);
  for (const id of CLASSES) {
    const c = nation.pop.classes[id];
    c.share = approach(c.share, targets[id], p.shareAdjustRate * dt);
    c.living = livingOf(nation, id, content);
    c.opinion = approach(c.opinion, c.living, p.opinionAdjustRate * dt);
  }
  const total = CLASSES.reduce((a, id) => a + nation.pop.classes[id].share, 0);
  for (const id of CLASSES) nation.pop.classes[id].share /= total;

  let weighted = 0;
  let people = 0;
  let worst = Infinity;
  nation.pop.poorest = null;
  for (const id of nation.provinces) {
    const map = state.map.provinces[id];
    if (!map) continue;
    const l = provinceLiving(state, nation, id);
    weighted += l * map.population;
    people += map.population;
    if (l < worst) {
      worst = l;
      nation.pop.poorest = id;
    }
  }
  nation.pop.regional = approach(
    nation.pop.regional,
    people > 0 ? weighted / people : 0.5,
    p.opinionAdjustRate * dt,
  );
}
