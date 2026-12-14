import { clamp01 } from '../core/math';
import type { Rng } from '../core/rng';
import type { Content, GovernmentType, IdeologyDef } from '../content/types';
import type { GameState, Nation } from '../state/types';
import { yearsPerTick } from './economy';

/**
 * PLACEHOLDER ideologies (data/ideologies.json, balance.ideology). Each nation has one. It is
 * drawn from the start era and government type, pulls opinion between nations by affinity, calms
 * or angers the ideological bloc, may change with a new leader and spreads slowly between
 * well-liked neighbours.
 */

export function ideologyDef(content: Content, id: string): IdeologyDef {
  const def = content.ideologies.find((i) => i.id === id);
  if (!def) throw new Error(`Unknown ideology ${id}`);
  return def;
}

function eraIdFor(year: number, content: Content): string {
  const found = content.eras.find((e) => year >= e.fromYear && year <= e.toYear);
  if (found) return found.id;
  const first = content.eras[0];
  const last = content.eras[content.eras.length - 1];
  return (year < (first?.fromYear ?? 0) ? first : last)?.id ?? 'early';
}

/** Draw an ideology for a government type in the era of `year`. */
export function pickIdeology(
  year: number,
  government: GovernmentType,
  rng: Rng,
  content: Content,
): string {
  const era = eraIdFor(year, content);
  const weights = content.ideologies.map(
    (i) => (i.eraWeights[era] ?? 0) * i.governmentWeights[government],
  );
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return (content.ideologies[0] as IdeologyDef).id;
  let roll = rng.next() * total;
  for (let i = 0; i < weights.length; i++) {
    roll -= weights[i] ?? 0;
    if (roll <= 0) return (content.ideologies[i] as IdeologyDef).id;
  }
  return (content.ideologies[content.ideologies.length - 1] as IdeologyDef).id;
}

/** +1 same, +0.5 close, -1 opposed, 0 otherwise (either side listing the other counts). */
export function affinity(content: Content, a: string, b: string): number {
  if (a === b) return 1;
  const da = ideologyDef(content, a);
  const db = ideologyDef(content, b);
  if (da.opposed.includes(b) || db.opposed.includes(a)) return -1;
  if (da.close.includes(b) || db.close.includes(a)) return 0.5;
  return 0;
}

/** 0..1: how well the nation's ideology goes with its government type. */
export function ideologyFit(nation: Nation, content: Content): number {
  const def = ideologyDef(content, nation.ideology);
  const best = Math.max(...Object.values(def.governmentWeights));
  return best > 0 ? def.governmentWeights[nation.government] / best : 0.5;
}

/** Approval target shift for the ideological bloc. */
export function ideologyApproval(nation: Nation, content: Content): number {
  return (ideologyFit(nation, content) - 0.5) * content.balance.ideology.fitApproval;
}

function change(nation: Nation, to: string, content: Content): void {
  if (to === nation.ideology) return;
  nation.ideology = to;
  const f = nation.factions.find((x) => x.id === 'ideological');
  if (f) f.approval = clamp01(f.approval - content.balance.ideology.shiftApprovalHit);
}

/** A new leader may bring another ideology (called from the leader system). */
export function leaderIdeology(state: GameState, nation: Nation, rng: Rng, content: Content): void {
  if (rng.next() >= content.balance.ideology.leaderShiftChance) return;
  change(nation, pickIdeology(state.date.year, nation.government, rng, content), content);
}

/** Yearly drift toward the ideology of the best-liked neighbour. */
export function updateIdeology(state: GameState, nation: Nation, rng: Rng, content: Content): void {
  const b = content.balance.ideology;
  const dt = yearsPerTick(state);
  if (rng.next() >= b.spreadChancePerYear * dt) return;
  let best: { opinion: number; ideology: string } | null = null;
  for (const rel of state.relations) {
    if (rel.a !== nation.id && rel.b !== nation.id) continue;
    const other = state.nations.find((n) => n.id === (rel.a === nation.id ? rel.b : rel.a));
    if (!other || other.ideology === nation.ideology || rel.opinion < b.spreadOpinion) continue;
    if (!best || rel.opinion > best.opinion)
      best = { opinion: rel.opinion, ideology: other.ideology };
  }
  if (!best) return;
  if (ideologyDef(content, best.ideology).governmentWeights[nation.government] < 0.5) return;
  change(nation, best.ideology, content);
}
