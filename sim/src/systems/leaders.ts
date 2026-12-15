import { leaderIdeology } from './ideology';
import type { Rng } from '../core/rng';
import { Rng as RngClass } from '../core/rng';
import { clamp01 } from '../core/math';
import type { Content } from '../content/types';
import { generateName, soundSetById } from '../worldgen';
import type { WorldMap } from '../worldgen';
import type { GameOver, GameState, Leader, LeaderCause, Nation } from '../state/types';
import { yearsPerTick } from './economy';
import { fatigueOf } from './rebels';
import { generalCoupChance, takeCoupGeneral } from './generals';
import { resolveElection, voteOut } from './opposition';

/**
 * PLACEHOLDER leaders (data/balance.json "leaders"; see docs/leaders.md). Each nation has a leader
 * character whose traits drive the AI. AI leaders age, die and (in democracies) lose elections or
 * hit the term limit; the player's leader is ageless with no term limit. Any nation can suffer a
 * coup or an assassination; for the player that ends the game.
 */

/** The date as a fractional year. */
export function yearOf(state: Pick<GameState, 'date'>): number {
  const d = state.date;
  return d.year + (d.month - 1) / 12 + (d.day - 1) / 365;
}

/** A leader's age in years. */
export function ageOf(state: Pick<GameState, 'date'>, leader: Leader): number {
  return yearOf(state) - leader.birthYear;
}

function leaderName(map: WorldMap, culture: number, rng: Rng): string {
  const set = soundSetById((map.cultures[culture] as { soundSet: string }).soundSet);
  const used = new Set<string>();
  const given = generateName(set, rng, 'place', used, 12);
  const family = generateName(set, rng, 'place', used, 12);
  return `${given} ${family}`;
}

/** A new leader in office from `sinceYear`, with the given traits. */
export function generateLeader(
  map: WorldMap,
  culture: number,
  sinceYear: number,
  age: number,
  cause: LeaderCause,
  traits: Leader['traits'],
  rng: Rng,
): Leader {
  return {
    name: leaderName(map, culture, rng),
    birthYear: sinceYear - age,
    sinceYear,
    cause,
    traits: { ...traits },
  };
}

/** The leader a nation starts with: a random age, already some years in office. */
export function startingLeader(
  map: WorldMap,
  culture: number,
  startYear: number,
  traits: Leader['traits'],
  rng: Rng,
  content: Content,
): Leader {
  const b = content.balance.leaders;
  const tenure = rng.next() * b.maxStartTenure;
  const ageAtOffice = rng.range(b.minAge, b.maxAge);
  return generateLeader(map, culture, startYear - tenure, ageAtOffice, 'start', traits, rng);
}

/** Put a new leader in office. Traits are copied to the nation so the AI behaves accordingly. */
export function replaceLeader(
  state: GameState,
  nation: Nation,
  cause: Exclude<LeaderCause, 'start'>,
  rng: Rng,
  content: Content,
): void {
  const b = content.balance.leaders;
  const old = nation.leader;
  let traits = { aggressive: rng.next(), cautious: rng.next() };
  if (nation.government === 'monarchy' && (cause === 'death' || cause === 'assassination')) {
    // An heir takes after the old ruler.
    const s = b.heirTraitShare;
    traits = {
      aggressive: s * old.traits.aggressive + (1 - s) * traits.aggressive,
      cautious: s * old.traits.cautious + (1 - s) * traits.cautious,
    };
  }
  if (cause === 'coup') traits.aggressive = clamp01(traits.aggressive * 0.5 + 0.5);
  const now = yearOf(state);
  nation.leader = generateLeader(
    state.map,
    nation.culture,
    now,
    rng.range(b.minAge, b.maxAge),
    cause,
    traits,
    rng,
  );
  nation.traits = { ...nation.leader.traits };
  leaderIdeology(state, nation, rng, content);
  nation.fatigueRelief = 0;
}

/** The chance per year of a coup against this nation's leader. */
export function coupChancePerYear(state: GameState, nation: Nation, content: Content): number {
  const b = content.balance.leaders;
  const military = nation.factions.find((f) => f.id === 'military');
  const interior = nation.cabinet.find((m) => m.ministry === 'interior');
  const years = Math.max(0, yearOf(state) - nation.leader.sinceYear);
  const raw =
    b.coupBase +
    b.coupPerLowStability * Math.max(0, 0.5 - nation.resources.stability) +
    b.coupPerMilitary * (military ? military.power * (1 - military.approval) : 0) +
    b.coupPerTenureYear * years +
    content.balance.rebels.coupPerFatigue * fatigueOf(state, nation, content) +
    generalCoupChance(state, nation, content);
  return raw * (1 + b.coupInteriorSwing * (0.5 - (interior?.skill ?? 0.5)));
}

/** Strip the leader from power by violence (an assassination operation or a lone attacker). */
export function assassinate(state: GameState, nation: Nation, rng: Rng, content: Content): void {
  replaceLeader(state, nation, 'assassination', rng, content);
  nation.resources.stability = clamp01(
    nation.resources.stability - content.balance.leaders.assassinationStability,
  );
  if (humanRuled(nation)) endRule(state, nation, 'assassination');
}

/**
 * A human ruler's game is over (coup or assassination): record it, end their opposition if they led
 * one, and hand the nation to the AI. Only this nation is affected; other human players go on.
 */
/** A human leads this nation: playing it, or absent with the AI standing in (multiplayer). */
export function humanRuled(nation: Nation): boolean {
  return !nation.aiControlled || nation.aiCover;
}

function endRule(state: GameState, nation: Nation, cause: GameOver['cause']): void {
  state.gameOvers.push({ nationId: nation.id, cause, tick: state.tick });
  state.oppositions = state.oppositions.filter((o) => o.nationId !== nation.id);
  nation.aiControlled = true;
  nation.aiCover = false;
}

function coup(state: GameState, nation: Nation, rng: Rng, content: Content): void {
  const b = content.balance.leaders;
  const general = takeCoupGeneral(state, nation, content);
  replaceLeader(state, nation, 'coup', rng, content);
  if (general) {
    nation.leader.name = general.name;
    nation.leader.birthYear = general.birthYear;
  }
  nation.resources.stability = clamp01(nation.resources.stability - b.coupStability);
  nation.resources.politicalCapital = 0;
  if (nation.government !== 'authoritarian') nation.government = 'authoritarian';
  for (const f of nation.factions) {
    if (f.id === 'military') {
      f.approval = clamp01(f.approval + b.coupMilitaryApproval);
      f.power += b.coupMilitaryPower;
    }
  }
  const total = nation.factions.reduce((a, f) => a + f.power, 0);
  for (const f of nation.factions) f.power /= total;
  if (humanRuled(nation) || state.oppositions.some((o) => o.nationId === nation.id)) {
    endRule(state, nation, 'coup');
  }
}

/**
 * One tick for one nation's leader: natural death, an election or term limit, a coup, a lone
 * assassin. `elected` says an election was held this tick. Mutates `nation` and `state`.
 */
export function updateLeaders(
  state: GameState,
  nation: Nation,
  elected: boolean,
  content: Content,
): void {
  const b = content.balance.leaders;
  const dt = yearsPerTick(state);
  const rng = RngClass.fromSeed('leader', state.seed, state.tick, nation.id);
  const age = ageOf(state, nation.leader);
  const tenure = yearOf(state) - nation.leader.sinceYear;

  if (rng.next() < coupChancePerYear(state, nation, content) * dt) {
    coup(state, nation, rng, content);
    return;
  }
  const unrest = Math.max(0, 0.5 - nation.resources.stability);
  if (rng.next() < b.assassinBase * (1 + b.assassinPerUnrest * unrest) * dt) {
    assassinate(state, nation, rng, content);
    return;
  }
  if (humanRuled(nation)) {
    // The player is ageless and has no term limit, but a democracy can still vote them out.
    if (elected && nation.government === 'democracy') {
      if (rng.next() < b.electionReplaceChance * (1 - nation.parliament.mandate)) {
        voteOut(state, nation, rng, content);
      }
    }
    return;
  }
  if (age > b.deathFromAge && rng.next() < b.deathPerYear * (age - b.deathFromAge) * dt) {
    replaceLeader(state, nation, 'death', rng, content);
    return;
  }
  if (elected && nation.government === 'democracy') {
    if (resolveElection(state, nation, rng, content)) return;
    const replace =
      tenure > b.termLimitYears ||
      rng.next() < b.electionReplaceChance * (1 - nation.parliament.mandate);
    if (replace) replaceLeader(state, nation, 'election', rng, content);
  }
}
