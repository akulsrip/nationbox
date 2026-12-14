import type { BranchId, Content, EraDef, TechDef, TechEffectKind } from '../content/types';
import type { GameState, Nation } from '../state/types';
import { yearsPerTick } from './economy';

export const BRANCH_IDS: readonly BranchId[] = [
  'agriculture',
  'industry',
  'extraction',
  'science',
  'military',
  'air',
  'naval',
  'nuclear',
];

/** The techs of a branch in research order (file order is chain order). */
export function branchTechs(branch: BranchId, content: Content): TechDef[] {
  return content.techs.filter((t) => t.branch === branch);
}

/** The next tech a branch can research, or undefined when the branch is finished. */
export function nextTech(nation: Nation, branch: BranchId, content: Content): TechDef | undefined {
  return branchTechs(branch, content).find((t) => !nation.research.techs.includes(t.id));
}

/** Product of (1 + amount) over the nation's unlocked techs with this effect. */
export function techMultiplier(nation: Nation, kind: TechEffectKind, content: Content): number {
  let m = 1;
  for (const id of nation.research.techs) {
    const tech = content.techs.find((t) => t.id === id);
    if (!tech) continue;
    for (const e of tech.effects) if (e.kind === kind) m *= 1 + e.amount;
  }
  return m;
}

/** Techs a nation starts with: everything from the era, shifted by its tech level. */
export function startingTechs(
  era: EraDef,
  startYear: number,
  rawLevel: number,
  content: Content,
): string[] {
  const shift = (rawLevel - era.techBaseline) * content.balance.research.techYearsPerLevel;
  const out: string[] = [];
  for (const branch of BRANCH_IDS) {
    for (const t of branchTechs(branch, content)) {
      if (t.historicalYear > startYear + shift) break; // chains: stop at the first one not reached
      out.push(t.id);
    }
  }
  return out;
}

export function techLevelOf(nation: Nation, content: Content): number {
  return content.techs.length > 0 ? nation.research.techs.length / content.techs.length : 0;
}

/** Research points per year the nation's spending turns into. */
export function researchPointsPerYear(nation: Nation, content: Content): number {
  return (
    nation.lastTick.researchSpend *
    content.balance.research.pointsPerMoney *
    (1 + nation.lawEffects.research) *
    techMultiplier(nation, 'researchSpeed', content) *
    (1 -
      content.balance.resources.advanced.rareResearchPenalty *
        (1 - nation.lastTick.resources.satisfaction.rareMetals))
  );
}

/** Points the nation needs for a tech now (soft year gating, size scaling, catch-up). */
export function techCost(
  state: GameState,
  nation: Nation,
  tech: TechDef,
  content: Content,
): number {
  const r = content.balance.research;
  const ahead = Math.max(0, tech.historicalYear - state.date.year);
  const size = Math.max(0.1, nation.lastTick.output / r.referenceOutput);
  let having = 0;
  for (const rel of state.relations) {
    if (rel.a !== nation.id && rel.b !== nation.id) continue;
    const other = state.nations.find((n) => n.id === (rel.a === nation.id ? rel.b : rel.a));
    if (other?.research.techs.includes(tech.id)) having += 1;
  }
  const catchUp = Math.min(r.catchupCap, r.catchupPerNation * having);
  return tech.cost * r.costScale * size * (1 + r.aheadPenaltyPerYear * ahead) * (1 - catchUp);
}

/**
 * Research for one nation and one tick: points go to each branch by its priority; when a branch's
 * progress reaches the cost of its next tech, that tech unlocks and the surplus carries over.
 */
export function updateResearch(state: GameState, nation: Nation, content: Content): void {
  const points = researchPointsPerYear(nation, content) * yearsPerTick(state);
  for (const branch of BRANCH_IDS) {
    nation.research.progress[branch] += points * nation.research.priorities[branch];
    for (;;) {
      const tech = nextTech(nation, branch, content);
      if (!tech) {
        nation.research.progress[branch] = 0;
        break;
      }
      const cost = techCost(state, nation, tech, content);
      if (nation.research.progress[branch] < cost) break;
      nation.research.progress[branch] -= cost;
      nation.research.techs.push(tech.id);
    }
  }
  nation.techLevel = techLevelOf(nation, content);
}
