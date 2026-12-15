import type { Rng } from '../core/rng';
import type { Content, FactionId, LawCategoryId } from '../content/types';
import type { GameState, Nation, ParliamentState } from '../state/types';
import { approach } from '../core/math';
import { yearsPerTick } from './economy';
import { lawCategory } from './laws';

export type VotePosition = 'for' | 'against' | 'abstain';

export interface VoteParty {
  faction: FactionId;
  seats: number;
  power: number;
  position: VotePosition;
  /** How much better (+) or worse (-) the faction finds the proposed level than the current one. */
  delta: number;
}

export interface LawVote {
  rule: 'vote' | 'veto' | 'advisory';
  passes: boolean;
  yes: number;
  no: number;
  /** Factions that block the law (veto and advisory rules). */
  blockedBy: FactionId[];
  parties: VoteParty[];
  reason: string;
}

const ELITE: readonly FactionId[] = ['military', 'business'];

function normalisedPower(nation: Nation): Record<FactionId, number> {
  const total = nation.factions.reduce((a, f) => a + f.power, 0);
  const out = {} as Record<FactionId, number>;
  for (const f of nation.factions) out[f.id] = f.power / total;
  return out;
}

export function ticksPerYear(state: Pick<GameState, 'config'>): number {
  return Math.round(1 / yearsPerTick(state));
}

export function initialParliament(
  state: Pick<GameState, 'config' | 'tick'>,
  nation: Nation,
  content: Content,
  rng: Rng,
): ParliamentState {
  const seats = normalisedPower(nation);
  const mandate = nation.factions.reduce((a, f) => a + (seats[f.id] ?? 0) * f.approval, 0);
  const demo = content.governments[nation.government].parliament === 'vote';
  const termTicks = content.balance.laws.electionYears * ticksPerYear(state);
  return {
    seats,
    nextElection: demo ? state.tick + 1 + Math.floor(rng.next() * termTicks) : null,
    lastElection: state.tick,
    mandate,
  };
}

/**
 * Democracies hold an election every term: seats are re-split from faction power and approval
 * (plus noise) and the mandate is the approval-weighted seat share. Other governments' seats
 * just follow faction power. Returns true when an election happened.
 */
export function updateParliament(
  state: GameState,
  nation: Nation,
  rng: Rng,
  content: Content,
): boolean {
  const b = content.balance.laws;
  const p = nation.parliament;
  const power = normalisedPower(nation);
  const rule = content.governments[nation.government].parliament;
  if (rule !== 'vote') {
    p.nextElection = null;
    let total = 0;
    for (const f of nation.factions) {
      p.seats[f.id] = approach(p.seats[f.id] ?? 0, power[f.id] ?? 0, 4 * yearsPerTick(state));
      total += p.seats[f.id] ?? 0;
    }
    for (const f of nation.factions) p.seats[f.id] = (p.seats[f.id] ?? 0) / total;
    p.mandate = nation.factions.reduce((a, f) => a + (p.seats[f.id] ?? 0) * f.approval, 0);
    return false;
  }
  p.nextElection ??= state.tick + b.electionYears * ticksPerYear(state);
  if (state.tick < p.nextElection) return false;
  const raw: Record<string, number> = {};
  let total = 0;
  for (const f of nation.factions) {
    const noise = 1 + b.electionNoise * (rng.next() * 2 - 1);
    raw[f.id] = (power[f.id] ?? 0) * (b.seatsApprovalWeight + f.approval) * noise;
    total += raw[f.id] ?? 0;
  }
  for (const f of nation.factions) p.seats[f.id] = (raw[f.id] ?? 0) / total;
  p.mandate = nation.factions.reduce((a, f) => a + (p.seats[f.id] ?? 0) * f.approval, 0);
  // Managed elections: the count is steered, so the government does better than the voters meant.
  if (nation.laws.elections.level === 1) {
    p.mandate = Math.min(1, p.mandate + content.balance.authoritarianism.managedMandateBonus);
  }
  p.lastElection = state.tick;
  p.nextElection = state.tick + b.electionYears * ticksPerYear(state);
  return true;
}

/** How parliament (or whoever stands in for it) would judge changing a category to `level`. */
export function evaluateLaw(
  nation: Nation,
  category: LawCategoryId,
  level: number,
  concession: FactionId | null,
  content: Content,
): LawVote {
  const b = content.balance.laws;
  const rule = content.governments[nation.government].parliament;
  const def = lawCategory(content, category);
  const cur = def.levels[nation.laws[category].level];
  const next = def.levels[level];
  const power = normalisedPower(nation);
  const parties: VoteParty[] = nation.factions.map((f) => {
    const delta = (next?.stance[f.id] ?? 0) - (cur?.stance[f.id] ?? 0);
    let position: VotePosition =
      delta > b.opposeThreshold ? 'for' : delta < -b.opposeThreshold ? 'against' : 'abstain';
    if (concession === f.id) position = 'for';
    return {
      faction: f.id,
      seats: nation.parliament.seats[f.id] ?? 0,
      power: power[f.id] ?? 0,
      position,
      delta,
    };
  });
  let yes = 0;
  let no = 0;
  for (const q of parties) {
    if (q.position === 'for') yes += q.seats;
    else if (q.position === 'against') no += q.seats;
  }
  const blockedBy: FactionId[] = [];
  let passes: boolean;
  let reason: string;
  if (rule === 'vote' && def.group === 'constitution' && nation.emergency) {
    passes = true;
    reason = 'Emergency powers: the constitution can be changed by decree, no vote needed.';
  } else if (rule === 'vote' && def.group === 'constitution') {
    const cast = yes + no;
    const share = cast > 0 ? yes / cast : 0;
    passes = share >= b.constitutionMajority && yes >= b.minYesShare;
    reason = passes
      ? `A constitutional majority is in favour (${pct(share)} of the votes cast).`
      : `A constitution change needs ${pct(b.constitutionMajority)} of the votes cast (${pct(yes)} of seats for, ${pct(no)} against).`;
  } else if (rule === 'vote') {
    passes = yes > no && yes >= b.minYesShare;
    reason = passes
      ? `Majority of seats in favour (${pct(yes)} for, ${pct(no)} against).`
      : yes < b.minYesShare && yes > no
        ? `Too few seats in favour (${pct(yes)}).`
        : `Parliament would vote it down (${pct(yes)} for, ${pct(no)} against).`;
  } else if (rule === 'veto') {
    for (const q of parties) {
      const f = nation.factions.find((x) => x.id === q.faction);
      if (
        ELITE.includes(q.faction) &&
        q.power >= b.vetoPower &&
        q.delta < b.vetoStance &&
        (f?.approval ?? 1) < b.vetoApproval &&
        concession !== q.faction
      ) {
        blockedBy.push(q.faction);
      }
    }
    passes = blockedBy.length === 0;
    reason = passes
      ? 'The rubber-stamp parliament will pass it.'
      : 'An elite faction would block it.';
  } else {
    const top = [...parties].sort((x, y) => y.power - x.power).slice(0, 2);
    for (const q of top) if (q.position === 'against') blockedBy.push(q.faction);
    passes = blockedBy.length === 0;
    reason = passes
      ? 'The strongest two factions do not object.'
      : 'One of the two strongest factions objects.';
  }
  return { rule, passes, yes, no, blockedBy, parties, reason };
}

function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}
