import { clamp01 } from '../core/math';
import type {
  Content,
  FactionId,
  GovernmentType,
  LawCategoryDef,
  LawCategoryId,
  LawEffectsDef,
} from '../content/types';
import type { GameState, LawEffects, LawState, Nation } from '../state/types';
import { yearsPerTick } from './economy';
import { modifierTotals } from './events';

export const LAW_CATEGORY_IDS: readonly LawCategoryId[] = [
  'economy',
  'labour',
  'civilRights',
  'pressFreedom',
  'conscription',
  'welfare',
  'education',
  'elections',
  'executive',
  'courts',
  'security',
];

const EFFECT_KEYS = [
  'output',
  'revenue',
  'manpower',
  'welfare',
  'research',
  'stability',
  'unrestSuppression',
  'politicalCapital',
  'coupRisk',
] as const;

const b2 = (content: Content) => content.balance.authoritarianism;

export function emptyLawEffects(): LawEffects {
  return {
    output: 0,
    revenue: 0,
    manpower: 0,
    welfare: 0,
    research: 0,
    stability: 0,
    unrestSuppression: 0,
    politicalCapital: 0,
    coupRisk: 0,
  };
}

export function lawCategory(content: Content, id: LawCategoryId): LawCategoryDef {
  const cat = content.laws.categories.find((c) => c.id === id);
  if (!cat) throw new Error(`Unknown law category ${id}`);
  return cat;
}

/** Laws a new nation starts with: the government type's start levels, else the middle level. */
export function startingLaws(
  government: GovernmentType,
  content: Content,
): Record<LawCategoryId, LawState> {
  const out = {} as Record<LawCategoryId, LawState>;
  const levels = content.laws.startLevels[government] ?? {};
  for (const id of LAW_CATEGORY_IDS) {
    const level = levels[id] ?? 1;
    // `since` far in the past so the start laws are fully phased in.
    out[id] = { level, from: level, since: -1_000_000 };
  }
  return out;
}

/** 0..1: how far a law change has phased in. */
export function lawPhase(
  state: Pick<GameState, 'config' | 'tick'>,
  law: LawState,
  content: Content,
): number {
  const years = (state.tick - law.since) * yearsPerTick(state);
  return clamp01(years / content.balance.laws.phaseInYears);
}

function levelEffects(def: LawCategoryDef, level: number): LawEffectsDef {
  return def.levels[level]?.effects ?? {};
}

/** What the nation's laws add up to now: effects blend from the old level to the new over the phase-in. */
export function computeLawEffects(
  state: Pick<GameState, 'config' | 'tick'>,
  nation: Nation,
  content: Content,
): LawEffects {
  const out = emptyLawEffects();
  const b = content.balance.laws;
  for (const id of LAW_CATEGORY_IDS) {
    const law = nation.laws[id];
    const def = lawCategory(content, id);
    const phase = lawPhase(state, law, content);
    const from = levelEffects(def, law.from);
    const to = levelEffects(def, law.level);
    for (const k of EFFECT_KEYS) {
      out[k] += (from[k] ?? 0) * (1 - phase) + (to[k] ?? 0) * phase;
    }
    // Reforms hurt before they help: a transition shock to stability that fades as it phases in.
    out.stability -= b.transitionStability * Math.abs(law.level - law.from) * (1 - phase);
  }
  if (nation.regime) {
    const r = b2(content).regimes[nation.regime];
    out.politicalCapital += r.politicalCapital;
    out.coupRisk += r.coupRisk;
  }
  const mod = modifierTotals(nation);
  out.output += mod.output;
  out.stability += mod.stability;
  return out;
}

/** Derived each tick, before production, so every system sees the same effects. */
export function updateLaws(state: GameState, nation: Nation, content: Content): void {
  nation.lawEffects = computeLawEffects(state, nation, content);
}

/** Faction approval shift from the laws now in force: how much it likes them (no phase-in). */
export function lawApprovalBonus(nation: Nation, faction: FactionId, content: Content): number {
  let total = 0;
  for (const id of LAW_CATEGORY_IDS) {
    total += lawCategory(content, id).levels[nation.laws[id].level]?.stance[faction] ?? 0;
  }
  if (nation.regime) {
    total += content.balance.authoritarianism.regimes[nation.regime].stance[faction] ?? 0;
  }
  return total * content.balance.laws.approvalPerStance;
}
