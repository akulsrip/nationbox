import { Rng } from '../core/rng';
import { worldgenParams } from './params';
import type { Province, WorldMap } from './types';

export type NationTier = 'great' | 'medium' | 'minor';

export interface NationSeed {
  /** Province index of the capital. */
  capital: number;
  tier: NationTier;
  /** Province indices, capital first. */
  provinces: number[];
}

export interface NationAssignment {
  /** Sorted by capital province, so ids do not reveal size. */
  nations: NationSeed[];
  /** Nation index per province. */
  owner: number[];
}

/** Provinces reachable from `source` in hops over land borders and sea links. */
function hopsFrom(provinces: readonly Province[], source: number): number[] {
  const dist = new Array<number>(provinces.length).fill(-1);
  dist[source] = 0;
  let frontier = [source];
  while (frontier.length > 0) {
    const next: number[] = [];
    for (const id of frontier) {
      const p = provinces[id] as Province;
      for (const n of [...p.neighbours.map((x) => x.id), ...p.seaLinks]) {
        if (dist[n] === -1) {
          dist[n] = (dist[id] as number) + 1;
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return dist;
}

function tiersFor(count: number): NationTier[] {
  const n = worldgenParams.nations;
  const great = Math.max(1, Math.round(count * n.greatShare));
  const minor = Math.min(count - great, Math.round(count * n.minorShare));
  const medium = count - great - minor;
  return [
    ...new Array<NationTier>(great).fill('great'),
    ...new Array<NationTier>(medium).fill('medium'),
    ...new Array<NationTier>(minor).fill('minor'),
  ];
}

function pickCapitals(map: WorldMap, count: number, rng: Rng): number[] {
  const attract = map.provinces.map((p) => p.population * (0.6 + 0.4 * rng.next()));
  const order = map.provinces
    .map((p) => p.id)
    .sort((a, b) => (attract[b] as number) - (attract[a] as number) || a - b);
  for (let spacing = worldgenParams.nations.capitalSpacingHops; spacing >= 1; spacing--) {
    const capitals: number[] = [];
    const dists: number[][] = [];
    for (const id of order) {
      if (dists.every((d) => (d[id] as number) >= spacing)) {
        capitals.push(id);
        dists.push(hopsFrom(map.provinces, id));
        if (capitals.length === count) return capitals;
      }
    }
  }
  throw new Error(`Could not place ${count} capitals on ${map.provinces.length} provinces`);
}

/**
 * Brief step 7: seed capitals, then grow nations outward over the province graph. Powers differ
 * in size (great, medium, minor). Each step, the nation furthest below its target share claims
 * the best neighbouring province (more enclosed and more populated is better); a nation only
 * crosses the sea when it has no free land neighbour.
 */
function attempt(map: WorldMap, count: number, rng: Rng): NationAssignment {
  const cfg = worldgenParams.nations;
  const provinces = map.provinces;
  const capitals = pickCapitals(map, count, rng);
  const tiers = tiersFor(count);
  const weights = tiers.map((t) => rng.range(cfg.weights[t][0], cfg.weights[t][1]));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const targets = weights.map((w) =>
    Math.max(cfg.minProvinces, (w / totalWeight) * provinces.length),
  );

  const owner = new Array<number>(provinces.length).fill(-1);
  const members: number[][] = capitals.map((c, i) => {
    owner[c] = i;
    return [c];
  });
  const meanPop = provinces.reduce((a, p) => a + p.population, 0) / provinces.length;
  let unowned = provinces.length - count;

  const bestCandidate = (
    nation: number,
    viaSea: boolean,
  ): { id: number; score: number } | undefined => {
    let best: { id: number; score: number } | undefined;
    const seen = new Set<number>();
    for (const m of members[nation] as number[]) {
      const p = provinces[m] as Province;
      const options = viaSea ? p.seaLinks : p.neighbours.map((x) => x.id);
      for (const id of options) {
        if (owner[id] !== -1 || seen.has(id)) continue;
        seen.add(id);
        const cand = provinces[id] as Province;
        const total = cand.neighbours.reduce((a, x) => a + x.border, 0) || 1;
        const mine = cand.neighbours.reduce(
          (a, x) => a + (owner[x.id] === nation ? x.border : 0),
          0,
        );
        const score =
          cfg.enclosureWeight * (mine / total) + cfg.populationWeight * (cand.population / meanPop);
        if (!best || score > best.score || (score === best.score && id < best.id))
          best = { id, score };
      }
    }
    return best;
  };

  while (unowned > 0) {
    // Nations ordered by how far below target they are.
    const order = members
      .map((m, i) => ({ i, fill: m.length / (targets[i] as number) }))
      .sort((a, b) => a.fill - b.fill || a.i - b.i);
    let claimed = false;
    for (const { i } of order) {
      const pick = bestCandidate(i, false) ?? bestCandidate(i, true);
      if (!pick) continue;
      owner[pick.id] = i;
      (members[i] as number[]).push(pick.id);
      unowned--;
      claimed = true;
      break;
    }
    if (!claimed) break; // unreachable leftovers; validation reports them
  }

  const nations = capitals
    .map((capital, i) => ({
      capital,
      tier: tiers[i] as NationTier,
      provinces: members[i] as number[],
    }))
    .sort((a, b) => a.capital - b.capital);
  const remap = new Map(capitals.map((c, i) => [i, nations.findIndex((n) => n.capital === c)]));
  return { nations, owner: owner.map((o) => (o < 0 ? -1 : (remap.get(o) as number))) };
}

/** Checks for the nation layout: complete, sizeable, connected, and bordering someone. */
export function validateNations(map: WorldMap, a: NationAssignment): string[] {
  const problems: string[] = [];
  const min = worldgenParams.nations.minProvinces;
  a.owner.forEach((o, id) => {
    if (o < 0) problems.push(`province ${id} has no owner`);
  });
  a.nations.forEach((nation, i) => {
    if (nation.provinces.length < min)
      problems.push(`nation ${i} has only ${nation.provinces.length} provinces`);
    // Territory must be one piece over land borders and sea links.
    const mine = new Set(nation.provinces);
    const seen = new Set<number>([nation.capital]);
    const stack = [nation.capital];
    let touchesOther = false;
    while (stack.length > 0) {
      const p = map.provinces[stack.pop() as number] as Province;
      for (const n of [...p.neighbours.map((x) => x.id), ...p.seaLinks]) {
        if (!mine.has(n)) touchesOther = true;
        else if (!seen.has(n)) {
          seen.add(n);
          stack.push(n);
        }
      }
    }
    if (seen.size !== mine.size) problems.push(`nation ${i} territory is split`);
    if (!touchesOther) problems.push(`nation ${i} borders no other nation`);
  });
  return problems;
}

/** Deterministic nation layout for a map; retries with new randomness if validation fails. */
export function assignNations(map: WorldMap, count: number): NationAssignment {
  if (!Number.isInteger(count) || count < 2) throw new Error('A world needs at least 2 nations');
  if (map.provinces.length < count * worldgenParams.nations.minProvinces) {
    throw new Error(`${map.provinces.length} provinces are too few for ${count} nations`);
  }
  const failures: string[] = [];
  for (let i = 0; i < worldgenParams.nations.attempts; i++) {
    const rng = Rng.fromSeed('nations', map.meta.seed, map.meta.attempt, i);
    const result = attempt(map, count, rng);
    const problems = validateNations(map, result);
    if (problems.length === 0) return result;
    failures.push(problems[0] as string);
  }
  throw new Error(
    `Nation placement failed ${failures.length} times: ${failures.slice(0, 3).join('; ')}`,
  );
}
