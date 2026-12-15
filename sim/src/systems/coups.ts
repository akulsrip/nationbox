import { clamp, clamp01 } from '../core/math';
import { Rng } from '../core/rng';
import type { Content } from '../content/types';
import type { Conspiracy, General, GameState, Nation, Plotter } from '../state/types';
import { yearsPerTick } from './economy';
import { fatigueOf } from './rebels';
import { commanding, generalCoupChance, generalRisk } from './generals';
import { carryOutCoup, yearOf } from './leaders';

/**
 * PLACEHOLDER coup conspiracies (data/balance.json "coups"; see docs/coups.md). The yearly coup
 * risk is built from visible causes (stability, an unhappy strong military, years in office,
 * incumbency fatigue, dangerous generals, the interior minister). A coup is no longer a hidden dice
 * roll: risk starts a conspiracy that grumbles, then plots, and only attempts to seize power after
 * months of warnings. The government can arrest, appease or sweep it, and a failed attempt is
 * survived at a cost (unless `survivesFailure` is switched off).
 */

export type CounterMeasure = 'arrest' | 'appease' | 'sweep';

export function emptyConspiracy(): Conspiracy {
  return {
    stage: 0,
    since: 0,
    plotter: null,
    revealed: false,
    weakened: false,
    cooldownUntil: 0,
    lastFailed: -1,
    appeasedAt: -1,
  };
}

/** Something the player or the news should hear about a conspiracy this tick. */
export type CoupNotice =
  | { type: 'coupWarning'; nationId: string; stage: 1 | 2; plotter: string | null }
  | { type: 'coupFailed'; nationId: string; plotter: string | null };

export interface RiskTerm {
  id: string;
  label: string;
  /** Contribution to the yearly risk. */
  value: number;
}

/** What the yearly coup risk is made of, so the interface can break it down on hover. */
export function coupRiskTerms(state: GameState, nation: Nation, content: Content): RiskTerm[] {
  const b = content.balance.leaders;
  const military = nation.factions.find((f) => f.id === 'military');
  const interior = nation.cabinet.find((m) => m.ministry === 'interior');
  const years = Math.max(0, yearOf(state) - nation.leader.sinceYear);
  const terms: RiskTerm[] = [
    { id: 'base', label: 'Always some risk', value: b.coupBase },
    {
      id: 'stability',
      label: 'Low stability',
      value: b.coupPerLowStability * Math.max(0, 0.5 - nation.resources.stability),
    },
    {
      id: 'military',
      label: 'A strong, unhappy military',
      value: b.coupPerMilitary * (military ? military.power * (1 - military.approval) : 0),
    },
    { id: 'tenure', label: 'Years in office', value: b.coupPerTenureYear * years },
    {
      id: 'fatigue',
      label: 'Incumbency fatigue',
      value: content.balance.rebels.coupPerFatigue * fatigueOf(state, nation, content),
    },
    {
      id: 'generals',
      label: 'Ambitious generals',
      value: generalCoupChance(state, nation, content),
    },
  ];
  const raw = terms.reduce((a, t) => a + t.value, 0);
  if (nation.lawEffects.coupRisk !== 0) {
    terms.push({
      id: 'security',
      label: 'Security services',
      value: raw * nation.lawEffects.coupRisk,
    });
  }
  terms.push({
    id: 'interior',
    label: 'Interior minister',
    value:
      terms.reduce((a, t) => a + t.value, 0) *
      b.coupInteriorSwing *
      (0.5 - (interior?.skill ?? 0.5)),
  });
  return terms;
}

/** The chance per year of a coup attempt starting to build against this nation's leader. */
export function coupChancePerYear(state: GameState, nation: Nation, content: Content): number {
  return coupRiskTerms(state, nation, content).reduce((a, t) => a + t.value, 0);
}

export const STAGE_LABEL = ['No sign of a plot', 'Grumbling', 'Plot'] as const;

function pickPlotter(state: GameState, nation: Nation, content: Content): Plotter {
  let best: General | null = null;
  let bestRisk = content.balance.generals.coupLeaderMinRisk;
  for (const g of nation.generals) {
    const r = generalRisk(g, commanding(state, nation, g), content);
    if (r >= bestRisk) {
      best = g;
      bestRisk = r;
    }
  }
  if (best) return { kind: 'general', generalId: best.id, name: best.name };
  return { kind: 'faction', generalId: null, name: 'the military faction' };
}

function skillOf(nation: Nation, ministry: 'interior' | 'intelligence'): number {
  return nation.cabinet.find((m) => m.ministry === ministry)?.skill ?? 0.5;
}

/** Chance that an attempt now would succeed. */
export function attemptChance(state: GameState, nation: Nation, content: Content): number {
  const b = content.balance.coups;
  const military = nation.factions.find((f) => f.id === 'military');
  const plotter = nation.conspiracy.plotter;
  const general =
    plotter?.generalId !== undefined && plotter.generalId !== null
      ? nation.generals.find((g) => g.id === plotter.generalId)
      : null;
  const p =
    b.attemptBase +
    b.attemptPerMilitary * (military ? military.power * (1 - military.approval) : 0) +
    (general ? b.attemptGeneral * general.popularity : 0) -
    b.attemptInterior * skillOf(nation, 'interior') -
    b.attemptAgency * nation.intel.share -
    (nation.conspiracy.weakened ? b.attemptWeakened : 0);
  void state;
  return clamp(p, b.attemptMin, b.attemptMax);
}

function endConspiracy(state: GameState, nation: Nation, content: Content): void {
  const c = nation.conspiracy;
  c.stage = 0;
  c.plotter = null;
  c.revealed = false;
  c.weakened = false;
  c.since = state.tick;
  c.cooldownUntil =
    state.tick + Math.ceil(content.balance.coups.cooldownYears / yearsPerTick(state));
}

/**
 * One tick of one nation's conspiracy. A nation may start grumbling, a grumble may become a plot, a
 * plot may attempt a coup (which succeeds or fails), and either stage may fizzle out.
 */
export function updateConspiracy(
  state: GameState,
  nation: Nation,
  rng: Rng,
  content: Content,
): CoupNotice[] {
  const b = content.balance.coups;
  const notices: CoupNotice[] = [];
  const dt = yearsPerTick(state);
  const c = nation.conspiracy;
  const risk = coupChancePerYear(state, nation, content);

  if (c.stage === 0) {
    if (state.tick < c.cooldownUntil) return notices;
    if (rng.next() >= b.startFactor * risk * dt) return notices;
    c.stage = 1;
    c.since = state.tick;
    c.plotter = pickPlotter(state, nation, content);
    c.revealed = false;
    c.weakened = false;
    notices.push({ type: 'coupWarning', nationId: nation.id, stage: 1, plotter: null });
    return notices;
  }

  // A plot hangs on its general: if the general has gone, so has the plot.
  const plotter = c.plotter;
  if (plotter?.kind === 'general' && !nation.generals.some((g) => g.id === plotter.generalId)) {
    endConspiracy(state, nation, content);
    return notices;
  }

  const fizzle = b.fizzlePerYear * Math.max(0, 1 - risk / b.riskRef) * (c.stage === 2 ? 0.5 : 1);
  if (rng.next() < fizzle * dt) {
    endConspiracy(state, nation, content);
    return notices;
  }

  const months = (state.tick - c.since) * dt * 12;
  if (c.stage === 1) {
    if (months >= b.grumbleMonths && rng.next() < b.advancePerYear * dt) {
      const detect = clamp01(
        b.detectBase +
          b.detectPerInterior * skillOf(nation, 'interior') +
          b.detectPerIntel * skillOf(nation, 'intelligence'),
      );
      c.stage = 2;
      c.since = state.tick;
      c.revealed = c.revealed || rng.next() < Math.min(0.95, detect);
      notices.push({
        type: 'coupWarning',
        nationId: nation.id,
        stage: 2,
        plotter: c.revealed && c.plotter ? c.plotter.name : null,
      });
    }
    return notices;
  }

  if (months >= b.plotMonths && rng.next() < b.attemptPerYear * dt) {
    const wins = !b.survivesFailure || rng.next() < attemptChance(state, nation, content);
    const name = c.plotter?.name ?? null;
    if (wins) {
      carryOutCoup(state, nation, rng, content);
      endConspiracy(state, nation, content);
      return notices;
    }
    nation.resources.stability = clamp01(nation.resources.stability - b.failStability);
    const mil = nation.factions.find((f) => f.id === 'military');
    if (mil) mil.approval = clamp01(mil.approval - b.failMilitaryApproval);
    if (c.plotter?.kind === 'general') {
      const id = c.plotter.generalId;
      nation.generals = nation.generals.filter((g) => g.id !== id);
      for (const w of state.wars) {
        if (w.commanders.attacker === id) w.commanders.attacker = null;
        if (w.commanders.defender === id) w.commanders.defender = null;
      }
    }
    endConspiracy(state, nation, content);
    c.lastFailed = state.tick;
    notices.push({ type: 'coupFailed', nationId: nation.id, plotter: name });
  }
  return notices;
}

/** Why a counter-measure cannot be used now, or null. */
export function cannotCounter(
  state: GameState,
  nation: Nation,
  measure: CounterMeasure,
  content: Content,
): string | null {
  const b = content.balance.coups;
  const c = nation.conspiracy;
  const money = (share: number): boolean =>
    nation.resources.treasury >= share * nation.lastTick.revenue;
  if (measure === 'appease') {
    const since = (state.tick - c.appeasedAt) * yearsPerTick(state);
    if (c.appeasedAt >= 0 && since < b.appeaseCooldownYears) return 'the officers were just paid';
    if (!money(b.appeaseMoney)) return 'not enough money';
    return null;
  }
  if (c.stage === 0) return 'no sign of a plot';
  if (measure === 'arrest') {
    if (!c.revealed || !c.plotter) return 'you do not know who is plotting; sweep first';
    return null;
  }
  if (c.weakened) return 'already swept';
  if (!money(b.sweepMoney)) return 'not enough money';
  return null;
}

/** Political capital a counter-measure costs. */
export function counterCost(measure: CounterMeasure, content: Content): number {
  const b = content.balance.coups;
  return measure === 'arrest' ? b.arrestCost : measure === 'sweep' ? b.sweepCost : 0;
}

/** Carry out a counter-measure (the caller has checked it and taken the political capital). */
export function applyCounter(
  state: GameState,
  nation: Nation,
  measure: CounterMeasure,
  content: Content,
): void {
  const b = content.balance.coups;
  const c = nation.conspiracy;
  const mil = nation.factions.find((f) => f.id === 'military');
  const rng = Rng.fromSeed('counter-coup', state.seed, state.tick, nation.id);
  if (measure === 'arrest') {
    if (c.plotter?.kind === 'general') {
      const id = c.plotter.generalId;
      nation.generals = nation.generals.filter((g) => g.id !== id);
      for (const w of state.wars) {
        if (w.commanders.attacker === id) w.commanders.attacker = null;
        if (w.commanders.defender === id) w.commanders.defender = null;
      }
    }
    if (mil) mil.approval = clamp01(mil.approval - b.arrestApproval);
    nation.resources.stability = clamp01(nation.resources.stability - b.arrestStability);
    endConspiracy(state, nation, content);
    return;
  }
  if (measure === 'appease') {
    nation.resources.treasury -= b.appeaseMoney * nation.lastTick.revenue;
    if (mil) mil.approval = clamp01(mil.approval + b.appeaseApproval);
    const plotter = c.plotter;
    for (const g of nation.generals) {
      const target = plotter?.kind === 'general' && plotter.generalId === g.id;
      g.loyalty = clamp01(g.loyalty + (target ? b.appeaseLoyalty : b.appeaseLoyaltyAll));
    }
    c.appeasedAt = state.tick;
    if (c.stage === 2 && rng.next() < b.appeaseDefuseFromPlot) {
      c.stage = 1;
      c.since = state.tick;
    } else if (c.stage === 1 && rng.next() < b.appeaseDefuseFromGrumble) {
      endConspiracy(state, nation, content);
    }
    return;
  }
  nation.resources.treasury -= b.sweepMoney * nation.lastTick.revenue;
  c.weakened = true;
  if (!c.revealed) {
    const chance = b.sweepReveal + b.sweepRevealPerIntel * skillOf(nation, 'intelligence');
    if (rng.next() < Math.min(0.95, chance)) c.revealed = true;
  }
}
