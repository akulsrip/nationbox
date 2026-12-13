import type { Content } from '../content/types';
import { clamp } from '../core/math';
import { Rng } from '../core/rng';
import { worldgenParams } from '../worldgen';
import type { NationAssignment, Province, WorldMap } from '../worldgen';
import type { HistoryEvent } from './types';

export interface BackstoryResult {
  /** The nation layout after history: provinces moved between nations, capitals untouched. */
  layout: NationAssignment;
  history: HistoryEvent[];
  /** grudge[loser][taker]: how much nation `loser` holds against `taker`, 0..1. */
  grudge: number[][];
}

export function nationIdFor(index: number): string {
  return `n${String(index + 1).padStart(3, '0')}`;
}

function links(p: Province): number[] {
  return [...p.neighbours.map((x) => x.id), ...p.seaLinks];
}

/** Is the territory one piece over land borders and sea links, from its capital? */
function connected(map: WorldMap, capital: number, members: ReadonlySet<number>): boolean {
  const seen = new Set<number>([capital]);
  const stack = [capital];
  while (stack.length > 0) {
    const p = map.provinces[stack.pop() as number] as Province;
    for (const n of links(p)) {
      if (members.has(n) && !seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  return seen.size === members.size;
}

/**
 * Brief step 9 (simplified): a few decades of rough history before the start date. Each step
 * every nation (in index order) may take one border province from a much weaker neighbour.
 * Wars and alliances do not exist as systems yet, so history is only province transfers, the
 * grudges they leave, and a log. Never takes a capital, never leaves a nation too small or split.
 * Uses its own random stream, so it never disturbs the rest of world creation.
 */
export function runBackstory(
  map: WorldMap,
  layout: NationAssignment,
  seed: number,
  startYear: number,
  years: number,
  content: Content,
): BackstoryResult {
  const cfg = content.balance.backstory;
  const count = layout.nations.length;
  const provinces: number[][] = layout.nations.map((n) => [...n.provinces]);
  const owner = [...layout.owner];
  const grudge = Array.from({ length: count }, () => new Array<number>(count).fill(0));
  const history: HistoryEvent[] = [];
  const steps = cfg.years > 0 && years > 0 ? Math.floor(years / cfg.stepYears) : 0;
  const rng = Rng.fromSeed('backstory', seed);
  const minSize = worldgenParams.nations.minProvinces;
  const meanPop = map.provinces.reduce((a, p) => a + p.population, 0) / map.provinces.length;
  const power = (i: number): number =>
    (provinces[i] as number[]).reduce((a, id) => a + (map.provinces[id] as Province).population, 0);

  for (let step = 0; step < steps; step++) {
    const year = startYear - years + step * cfg.stepYears + Math.floor(cfg.stepYears / 2);
    for (const row of grudge)
      for (let j = 0; j < count; j++) row[j] = (row[j] as number) * cfg.grudgeKeptPerStep;

    for (let a = 0; a < count; a++) {
      const roll = rng.next(); // always drawn, so the stream does not depend on the outcome
      const powerA = power(a);
      const mine = new Set(provinces[a] as number[]);
      const candidates: { id: number; from: number; score: number }[] = [];
      for (const id of [...mine].sort((x, y) => x - y)) {
        for (const n of links(map.provinces[id] as Province)) {
          const b = owner[n] as number;
          if (b === a || candidates.some((c) => c.id === n)) continue;
          const target = provinces[b] as number[];
          if (n === (layout.nations[b] as { capital: number }).capital) continue;
          if (target.length <= minSize) continue;
          const ratio = powerA / Math.max(1e-9, power(b));
          if (ratio < cfg.minPowerRatio) continue;
          const remaining = new Set(target.filter((x) => x !== n));
          if (!connected(map, (layout.nations[b] as { capital: number }).capital, remaining)) {
            continue;
          }
          const p = map.provinces[n] as Province;
          const aCulture = (
            map.provinces[(layout.nations[a] as { capital: number }).capital] as Province
          ).culture;
          const score =
            (p.culture === aCulture ? cfg.cultureBonus : 0) +
            0.5 * clamp(ratio - 1, 0, 2) +
            0.3 * (p.population / meanPop) +
            0.3 * rng.next();
          candidates.push({ id: n, from: b, score });
        }
      }
      if (candidates.length === 0) continue;
      const best = candidates.reduce((x, y) =>
        y.score > x.score || (y.score === x.score && y.id < x.id) ? y : x,
      );
      const edge = clamp((powerA / Math.max(1e-9, power(best.from)) - 1) / 2, 0, 1);
      if (roll >= cfg.takeChance * edge) continue;
      provinces[best.from] = (provinces[best.from] as number[]).filter((x) => x !== best.id);
      (provinces[a] as number[]).push(best.id);
      owner[best.id] = a;
      const row = grudge[best.from] as number[];
      row[a] = clamp((row[a] as number) + cfg.grudgePerLoss, 0, 1);
      history.push({
        year,
        type: 'provinceTaken',
        from: nationIdFor(best.from),
        to: nationIdFor(a),
        province: best.id,
      });
    }
  }

  return {
    layout: {
      owner,
      nations: layout.nations.map((n, i) => ({ ...n, provinces: provinces[i] as number[] })),
    },
    history,
    grudge,
  };
}
