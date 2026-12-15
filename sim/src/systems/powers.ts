import { Rng } from '../core/rng';
import { clamp, clamp01 } from '../core/math';
import type { Content } from '../content/types';
import type { GameState, Nation, RegimeType } from '../state/types';
import { closeConstitution, foreignReaction } from './regime';
import { humanRuledNation } from './humanRuled';
import { voteOut } from './opposition';
import { ticksPerYear } from './parliament';

type ActionResult = { ok: true } | { ok: false; reason: string };

/** Why this nation could face an emergency now (war, unrest, rebellion, a coup plot), or null. */
export function emergencyReason(
  state: Pick<GameState, 'wars' | 'provinceState'>,
  nation: Nation,
  content: Content,
): string | null {
  const b = content.balance.powers;
  if (state.wars.some((w) => w.attacker === nation.id || w.defender === nation.id)) return 'war';
  if (nation.resources.stability < b.emergencyStability) return 'unrest';
  const hold = content.balance.rebels.holdAt;
  if (nation.provinces.some((id) => (state.provinceState[id]?.rebels ?? 0) >= hold)) {
    return 'rebellion';
  }
  if (nation.conspiracy.stage === 2) return 'a coup plot';
  return null;
}

/** Political capital to declare (or extend) emergency powers now. */
export function emergencyCost(nation: Nation, content: Content): number {
  const b = content.balance.powers;
  let cost = b.emergencyCost;
  for (let i = 0; i < (nation.emergency?.extensions ?? 0); i++) cost *= b.extensionCostFactor;
  return Math.round(cost);
}

/** Why emergency powers cannot be declared (or extended) now, or null. */
export function cannotDeclareEmergency(
  state: Pick<GameState, 'wars' | 'provinceState'>,
  nation: Nation,
  content: Content,
): string | null {
  if (nation.government === 'authoritarian')
    return 'an authoritarian state already rules by decree';
  if (nation.emergency) return null;
  if (!emergencyReason(state, nation, content)) {
    return 'there is no crisis: needs a war, unrest, a rebellion or a coup plot';
  }
  return null;
}

/** Declare emergency powers, or extend them by another year. The caller took the political capital. */
export function declareEmergency(state: GameState, nation: Nation, content: Content): ActionResult {
  const b = content.balance.powers;
  const why = cannotDeclareEmergency(state, nation, content);
  if (why) return { ok: false, reason: why };
  const years = b.emergencyYears * ticksPerYear(state);
  const ideological = nation.factions.find((f) => f.id === 'ideological');
  if (ideological) {
    ideological.approval = clamp01(ideological.approval - b.emergencyIdeologicalHit);
  }
  if (nation.emergency) {
    nation.emergency.until += years;
    nation.emergency.extensions += 1;
  } else {
    const law = nation.laws.executive;
    nation.emergency = {
      since: state.tick,
      until: state.tick + years,
      extensions: 0,
      previousExecutive: law.level,
    };
    if (law.level !== 0) nation.laws.executive = { level: 0, from: law.level, since: state.tick };
  }
  // A human ruler can be impeached for grabbing powers (the military's goodwill protects them).
  if (nation.government === 'democracy' && humanRuledNation(nation)) {
    const rng = Rng.fromSeed('emergencyImpeach', state.seed, state.tick, nation.id);
    const mil = nation.factions.find((f) => f.id === 'military');
    if (rng.next() < b.emergencyImpeachChance * (1 - (mil?.approval ?? 0.5))) {
      voteOut(state, nation, rng, content);
      nation.emergency = null;
    }
  }
  return { ok: true };
}

/** End emergency powers (they ran out, or the ruler gave them up). */
export function endEmergency(state: GameState, nation: Nation): void {
  const e = nation.emergency;
  if (!e) return;
  nation.emergency = null;
  const law = nation.laws.executive;
  if (nation.government !== 'authoritarian' && law.level === 0 && e.previousExecutive !== 0) {
    nation.laws.executive = { level: e.previousExecutive, from: 0, since: state.tick };
  }
}

/** One tick: emergency powers expire. */
export function updatePowers(state: GameState, nation: Nation): void {
  if (nation.emergency && state.tick >= nation.emergency.until) endEmergency(state, nation);
}

export interface SelfCoupTerm {
  id: string;
  label: string;
  value: number;
}

/** What the chance of a successful self-coup is made of (for the hover and the confirm). */
export function selfCoupTerms(nation: Nation, content: Content): SelfCoupTerm[] {
  const b = content.balance.powers;
  const mil = nation.factions.find((f) => f.id === 'military');
  const skill = (m: 'interior' | 'intelligence'): number =>
    nation.cabinet.find((x) => x.ministry === m)?.skill ?? 0.5;
  const loyalty = nation.generals.length
    ? nation.generals.reduce((a, g) => a + g.loyalty, 0) / nation.generals.length
    : 0.5;
  return [
    { id: 'base', label: 'Nerve', value: b.selfCoupBase },
    {
      id: 'military',
      label: 'A strong military that backs you',
      value: b.selfCoupPerMilitary * (mil ? mil.power * mil.approval : 0),
    },
    {
      id: 'interior',
      label: 'Interior minister',
      value: b.selfCoupPerInterior * skill('interior'),
    },
    {
      id: 'intel',
      label: 'Intelligence chief',
      value: b.selfCoupPerIntel * skill('intelligence'),
    },
    { id: 'loyalty', label: 'Loyal generals', value: b.selfCoupPerLoyalty * loyalty },
  ];
}

export function selfCoupChance(nation: Nation, content: Content): number {
  const b = content.balance.powers;
  const raw = selfCoupTerms(nation, content).reduce((a, t) => a + t.value, 0);
  return clamp(raw, b.selfCoupMin, b.selfCoupMax);
}

export function cannotSelfCoup(nation: Nation, content: Content): string | null {
  if (nation.government !== 'democracy' && nation.government !== 'monarchy') {
    return 'only a democracy or a monarchy can be seized';
  }
  const mil = nation.factions.find((f) => f.id === 'military');
  const need = content.balance.powers.selfCoupMinMilitary;
  if (!mil || mil.approval < need) {
    return `the military must approve of you at least ${Math.round(need * 100)}%`;
  }
  return null;
}

/** Seize absolute power. The caller took the political capital. */
export function selfCoup(
  state: GameState,
  nation: Nation,
  regime: RegimeType,
  content: Content,
): ActionResult {
  const why = cannotSelfCoup(nation, content);
  if (why) return { ok: false, reason: why };
  const b = content.balance.powers;
  const rng = Rng.fromSeed('selfCoup', state.seed, state.tick, nation.id);
  if (rng.next() < selfCoupChance(nation, content)) {
    closeConstitution(state, nation);
    nation.government = 'authoritarian';
    nation.regime = regime === 'oneParty' ? 'oneParty' : 'personal';
    nation.regimeSince = state.tick;
    nation.emergency = null;
    nation.parliament.nextElection = null;
    nation.resources.stability = clamp01(nation.resources.stability - b.selfCoupStability);
    const ideological = nation.factions.find((f) => f.id === 'ideological');
    if (ideological) {
      ideological.approval = clamp01(ideological.approval - b.selfCoupIdeologicalApproval);
    }
    foreignReaction(
      state,
      nation,
      'closed',
      content,
      b.selfCoupOpinion / content.balance.authoritarianism.flipOpinion,
    );
    nation.lastSelfCoup = state.tick;
    return { ok: true };
  }
  // Failure: a democracy impeaches its ruler; a monarchy's officers start plotting.
  nation.lastSelfCoup = state.tick;
  if (nation.government === 'democracy') {
    if (humanRuledNation(nation)) voteOut(state, nation, rng, content);
    else nation.resources.stability = clamp01(nation.resources.stability - b.selfCoupStability);
  } else {
    const c = nation.conspiracy;
    c.stage = 2;
    c.since = state.tick;
    c.plotter = { kind: 'faction', generalId: null, name: 'the military faction' };
    c.revealed = true;
    c.weakened = false;
    nation.resources.stability = clamp01(nation.resources.stability - b.selfCoupStability);
  }
  return { ok: true };
}
