import type { Content, ConstitutionLawId, LawCategoryId } from '../content/types';
import type { GameState, Nation, RegimeType } from '../state/types';
import { clamp01 } from '../core/math';
import { yearsPerTick } from './economy';
import { ticksPerYear } from './parliament';
import { humanRuledNation } from './humanRuled';

/** The constitution laws, level 0 the most authoritarian. */
export const CONSTITUTION_LAWS: readonly ConstitutionLawId[] = [
  'elections',
  'executive',
  'courts',
  'security',
];

export interface MeterTerm {
  id: LawCategoryId;
  label: string;
  /** Points this law adds to the 0..100 meter. */
  value: number;
}

/** What the authoritarianism meter is made of, so the interface can break it down on hover. */
export function authoritarianismTerms(nation: Nation, content: Content): MeterTerm[] {
  const w = content.balance.authoritarianism.weights;
  const ids = Object.keys(w) as (keyof typeof w)[];
  return ids.map((id) => {
    const def = content.laws.categories.find((c) => c.id === id);
    const top = (def?.levels.length ?? 3) - 1;
    const level = nation.laws[id].level;
    return {
      id,
      label: def?.label ?? id,
      value: (100 * w[id] * (top - level)) / top,
    };
  });
}

/** 0..100: how authoritarian the laws make the state (0 open, 100 closed). Derived, never stored. */
export function authoritarianism(nation: Nation, content: Content): number {
  return authoritarianismTerms(nation, content).reduce((a, t) => a + t.value, 0);
}

/** Extra hidden unrest every province builds from heavy repression (0 at meter 50 or below). */
export function repressionUnrest(nation: Nation, content: Content): number {
  const b = content.balance.authoritarianism;
  return (b.unrestPerMeter * Math.max(0, authoritarianism(nation, content) - 50)) / 50;
}

/** Foreign opinion lost between two nations that run their states differently. */
export function regimeOpinion(a: Nation, b: Nation, content: Content): number {
  return (
    (-content.balance.authoritarianism.opinionPerGap *
      Math.abs(authoritarianism(a, content) - authoritarianism(b, content))) /
    100
  );
}

/** Put the constitution at its most authoritarian (a coup or a seizure of power). */
export function closeConstitution(state: GameState, nation: Nation): void {
  for (const id of CONSTITUTION_LAWS) {
    const law = nation.laws[id];
    if (law.level !== 0) nation.laws[id] = { level: 0, from: law.level, since: state.tick };
  }
}

/** A government change the news can report (set by `updateRegime`). */
export type RegimeChange = 'suspended' | 'restored';

/** Hardline ideologies tend to build a one-party state rather than personal rule. */
export function regimeForIdeology(ideology: string): RegimeType {
  return ['communist', 'fascist'].includes(ideology) ? 'oneParty' : 'personal';
}

/** Sudden jumps cost trust with democracies; opening up earns a little goodwill. */
export function foreignReaction(
  state: GameState,
  nation: Nation,
  kind: 'closed' | 'opened',
  content: Content,
  scale = 1,
): void {
  const b = content.balance.authoritarianism;
  const sign = kind === 'closed' ? -1 : 1;
  for (const rel of state.relations) {
    if (rel.a !== nation.id && rel.b !== nation.id) continue;
    const other = state.nations.find((n) => n.id === (rel.a === nation.id ? rel.b : rel.a));
    if (!other || other.government !== 'democracy') continue;
    rel.opinion = clamp01(rel.opinion + sign * b.flipOpinion * scale);
    rel.trust = clamp01(rel.trust + sign * b.flipTrust * scale);
  }
}

/**
 * A democracy whose elections are suspended becomes an authoritarian state; an authoritarian state
 * that holds free elections becomes a democracy (monarchies keep their type). Also lets an AI
 * junta hand over to a civilian-looking regime after a while. Returns the change.
 */
export function updateRegime(
  state: GameState,
  nation: Nation,
  content: Content,
): RegimeChange | null {
  const b = content.balance.authoritarianism;
  const elections = nation.laws.elections.level;
  if (nation.government === 'democracy' && elections === 0) {
    nation.government = 'authoritarian';
    nation.regime = humanRuledNation(nation) ? 'personal' : regimeForIdeology(nation.ideology);
    nation.regimeSince = state.tick;
    nation.emergency = null;
    nation.parliament.nextElection = null;
    foreignReaction(state, nation, 'closed', content);
    return 'suspended';
  }
  if (nation.government === 'authoritarian' && elections === 2) {
    nation.government = 'democracy';
    nation.regime = null;
    nation.regimeSince = state.tick;
    nation.revolution.stage = 0;
    nation.resources.stability = Math.max(0, nation.resources.stability - b.democratisationShock);
    nation.parliament.nextElection = state.tick + b.firstElectionYears * ticksPerYear(state);
    foreignReaction(state, nation, 'opened', content);
    return 'restored';
  }
  if (
    nation.government === 'authoritarian' &&
    nation.regime === 'junta' &&
    !humanRuledNation(nation) &&
    (state.tick - nation.regimeSince) * yearsPerTick(state) >= b.juntaYears
  ) {
    nation.regime = regimeForIdeology(nation.ideology);
    nation.regimeSince = state.tick;
  }
  return null;
}

/** Yearly decay factor for an opposition whose nation is no longer a democracy. */
export function undergroundDecay(state: GameState, content: Content): number {
  return content.balance.authoritarianism.undergroundDecayPerYear * yearsPerTick(state);
}
