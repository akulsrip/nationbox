import { clamp, clamp01 } from '../core/math';
import { Rng } from '../core/rng';
import type { Content } from '../content/types';
import type { GameState, Nation } from '../state/types';
import { yearsPerTick } from './economy';
import { fatigueOf } from './rebels';
import { endRule, replaceLeader } from './leaders';
import { humanRuledNation } from './humanRuled';
import { oppositionOf, winBack } from './opposition';
import { lawCategory } from './laws';
import { ticksPerYear } from './parliament';
import type { RiskTerm } from './coups';

export type RevolutionMeasure = 'concede' | 'crackdown' | 'reform';

export type RevolutionNotice = { type: 'revolutionWarning'; nationId: string; stage: 1 | 2 };

export const REVOLUTION_STAGE_LABEL = ['Quiet', 'Protests', 'Mass movement'] as const;

/** Revolutions only threaten authoritarian states. */
export function revolutionPossible(nation: Nation): boolean {
  return nation.government === 'authoritarian';
}

/** What the yearly revolution risk is made of (for the hover). */
export function revolutionRiskTerms(
  state: Pick<GameState, 'tick' | 'date'>,
  nation: Nation,
  content: Content,
): RiskTerm[] {
  const b = content.balance.revolution;
  const faction = (id: 'workers' | 'ideological'): number =>
    nation.factions.find((f) => f.id === id)?.approval ?? 0.5;
  const terms: RiskTerm[] = [
    { id: 'base', label: 'Always some discontent', value: b.base },
    { id: 'unrest', label: 'Hidden dissent', value: b.perUnrest * nation.lastTick.unrest },
    {
      id: 'stability',
      label: 'Low stability',
      value: b.perLowStability * Math.max(0, 0.5 - nation.resources.stability),
    },
    { id: 'workers', label: 'Angry workers', value: b.perAngryWorkers * (1 - faction('workers')) },
    {
      id: 'bloc',
      label: 'An angry ideological bloc',
      value: b.perAngryBloc * (1 - faction('ideological')),
    },
    {
      id: 'fatigue',
      label: 'Years of the same rule',
      value: b.perFatigue * fatigueOf(state, nation, content),
    },
  ];
  const raw = terms.reduce((a, t) => a + t.value, 0);
  const security =
    lawCategory(content, 'security').levels[nation.laws.security.level]?.effects.coupRisk ?? 0;
  if (security !== 0)
    terms.push({ id: 'security', label: 'Security services', value: raw * security });
  if (nation.revolution.reformUntil > state.tick) {
    terms.push({ id: 'reforms', label: 'Recent reforms', value: -raw * b.reformFactor });
  }
  return terms;
}

export function revolutionChancePerYear(
  state: Pick<GameState, 'tick' | 'date'>,
  nation: Nation,
  content: Content,
): number {
  return Math.max(
    0,
    revolutionRiskTerms(state, nation, content).reduce((a, t) => a + t.value, 0),
  );
}

/** Chance that a mass movement succeeds when it attempts to take power now. */
export function revolutionAttemptChance(nation: Nation, content: Content): number {
  const b = content.balance.revolution;
  const security =
    lawCategory(content, 'security').levels[nation.laws.security.level]?.effects.coupRisk ?? 0;
  const p =
    b.attemptBase +
    b.attemptPerUnrest * nation.lastTick.unrest +
    b.attemptPerLowStability * Math.max(0, 0.5 - nation.resources.stability) +
    security * 0.5;
  return clamp(p, b.attemptMin, b.attemptMax);
}

function endMovement(state: GameState, nation: Nation, content: Content, failed: boolean): void {
  const r = nation.revolution;
  r.stage = 0;
  r.since = state.tick;
  r.cooldownUntil =
    state.tick + Math.ceil(content.balance.revolution.cooldownYears / yearsPerTick(state));
  if (failed) r.lastFailed = state.tick;
}

/** A revolution succeeds: a democracy (or a new one-party state) replaces the regime. */
export function carryOutRevolution(
  state: GameState,
  nation: Nation,
  rng: Rng,
  content: Content,
): void {
  const b = content.balance.revolution;
  const opposition = oppositionOf(state, nation.id);
  const oneParty = !opposition && rng.next() < b.oneParty;
  nation.resources.stability = clamp01(nation.resources.stability - b.stabilityAfter);
  nation.resources.politicalCapital = 0;
  nation.emergency = null;
  endMovement(state, nation, content, false);
  nation.regimeSince = state.tick;
  if (oneParty) {
    replaceLeader(state, nation, 'revolution', rng, content);
    nation.regime = 'oneParty';
    nation.laws.elections = { level: 1, from: nation.laws.elections.level, since: state.tick };
  } else {
    for (const id of ['elections', 'executive', 'courts', 'security'] as const) {
      nation.laws[id] = { level: 2, from: nation.laws[id].level, since: state.tick };
    }
    nation.government = 'democracy';
    nation.regime = null;
    nation.parliament.nextElection =
      state.tick + content.balance.authoritarianism.firstElectionYears * ticksPerYear(state);
    if (opposition) {
      // The underground opposition rides the revolution back to power.
      winBack(state, nation, rng, content);
      nation.leader.cause = 'revolution';
      return;
    }
    replaceLeader(state, nation, 'revolution', rng, content);
  }
  if (humanRuledNation(nation)) endRule(state, nation, 'revolution');
}

/** One tick of one nation's revolution movement. */
export function updateRevolution(
  state: GameState,
  nation: Nation,
  rng: Rng,
  content: Content,
): RevolutionNotice[] {
  const notices: RevolutionNotice[] = [];
  const r = nation.revolution;
  if (!revolutionPossible(nation)) {
    if (r.stage !== 0) endMovement(state, nation, content, false);
    return notices;
  }
  const b = content.balance.revolution;
  const dt = yearsPerTick(state);
  const risk = revolutionChancePerYear(state, nation, content);
  if (r.stage === 0) {
    if (state.tick < r.cooldownUntil) return notices;
    if (rng.next() >= b.startFactor * risk * dt) return notices;
    r.stage = 1;
    r.since = state.tick;
    notices.push({ type: 'revolutionWarning', nationId: nation.id, stage: 1 });
    return notices;
  }
  const fizzle = b.fizzlePerYear * Math.max(0, 1 - risk / b.riskRef) * (r.stage === 2 ? 0.5 : 1);
  if (rng.next() < fizzle * dt) {
    endMovement(state, nation, content, false);
    return notices;
  }
  const months = (state.tick - r.since) * dt * 12;
  if (r.stage === 1) {
    if (months >= b.protestMonths && rng.next() < b.advancePerYear * dt) {
      r.stage = 2;
      r.since = state.tick;
      notices.push({ type: 'revolutionWarning', nationId: nation.id, stage: 2 });
    }
    return notices;
  }
  if (months >= b.movementMonths && rng.next() < b.attemptPerYear * dt) {
    if (rng.next() < revolutionAttemptChance(nation, content)) {
      carryOutRevolution(state, nation, rng, content);
    } else {
      nation.resources.stability = clamp01(nation.resources.stability - b.failStability);
      endMovement(state, nation, content, true);
    }
  }
  return notices;
}

export function revolutionCost(measure: RevolutionMeasure, content: Content): number {
  const b = content.balance.revolution;
  return measure === 'concede'
    ? b.concedeCost
    : measure === 'crackdown'
      ? b.crackdownCost
      : b.reformCost;
}

export function cannotCounterRevolution(
  nation: Nation,
  measure: RevolutionMeasure,
  content: Content,
): string | null {
  if (!revolutionPossible(nation)) return 'only an authoritarian state faces a revolution';
  if (measure === 'concede') return null;
  if (nation.revolution.stage === 0) return 'no sign of a movement';
  if (
    measure === 'reform' &&
    nation.resources.treasury < content.balance.revolution.reformMoney * nation.lastTick.revenue
  ) {
    return 'not enough money';
  }
  return null;
}

/** Carry out a counter-measure (the caller checked it and took the political capital). */
export function applyRevolutionCounter(
  state: GameState,
  nation: Nation,
  measure: RevolutionMeasure,
  content: Content,
): void {
  const b = content.balance.revolution;
  const r = nation.revolution;
  const rng = Rng.fromSeed('counter-revolution', state.seed, state.tick, nation.id);
  if (measure === 'concede') {
    // Free elections: the state becomes a democracy (the regime step does the rest next tick).
    nation.laws.elections = { level: 2, from: nation.laws.elections.level, since: state.tick };
    endMovement(state, nation, content, false);
    return;
  }
  if (measure === 'reform') {
    nation.resources.treasury -= b.reformMoney * nation.lastTick.revenue;
    r.reformUntil = state.tick + Math.ceil(b.reformYears / yearsPerTick(state));
    for (const f of nation.factions) {
      if (f.id === 'workers' || f.id === 'ideological') f.approval = clamp01(f.approval + 0.1);
    }
    return;
  }
  r.crackdownAt = state.tick;
  const workers = nation.factions.find((f) => f.id === 'workers');
  if (workers) workers.approval = clamp01(workers.approval - b.crackdownWorkersApproval);
  nation.resources.stability = clamp01(nation.resources.stability - b.crackdownStability);
  if (rng.next() < b.crackdownBackfire) {
    // The streets answer force with more anger.
    if (r.stage === 1) {
      r.stage = 2;
      r.since = state.tick;
    }
    return;
  }
  if (r.stage === 2) {
    r.stage = 1;
    r.since = state.tick;
  } else endMovement(state, nation, content, false);
}
