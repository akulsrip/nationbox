import type { GameState } from '@nationbox/sim';

export interface NationSummary {
  id: string;
  government: string;
  provinces: number;
  population: number;
  treasury: number;
  industryCivilian: number;
  industryMilitary: number;
  stability: number;
  warSupport: number;
  politicalCapital: number;
}

export interface Summary {
  seed: number;
  nations: number;
  ticks: number;
  startDate: string;
  endDate: string;
  stateHash: string;
  stability: { min: number; mean: number; max: number; minEver: number };
  warSupport: { mean: number };
  meanTension: number;
  decisions: { total: number; changes: number; changeRate: number };
  rejectedActions: number;
  final: NationSummary[];
}

/** Running aggregates collected while the simulation steps. */
export class StatsCollector {
  minStabilityEver = 1;
  decisions = 0;
  changes = 0;
  rejected = 0;

  observe(state: GameState): void {
    for (const n of state.nations) {
      if (n.resources.stability < this.minStabilityEver)
        this.minStabilityEver = n.resources.stability;
    }
  }
}

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

export function summarise(
  state: GameState,
  stats: StatsCollector,
  startDate: string,
  endDate: string,
  hash: string,
): Summary {
  const st = state.nations.map((n) => n.resources.stability);
  return {
    seed: state.seed,
    nations: state.nations.length,
    ticks: state.tick,
    startDate,
    endDate,
    stateHash: hash,
    stability: {
      min: Math.min(...st),
      mean: mean(st),
      max: Math.max(...st),
      minEver: stats.minStabilityEver,
    },
    warSupport: { mean: mean(state.nations.map((n) => n.resources.warSupport)) },
    meanTension: mean(state.relations.map((r) => r.tension)),
    decisions: {
      total: stats.decisions,
      changes: stats.changes,
      changeRate: stats.decisions ? stats.changes / stats.decisions : 0,
    },
    rejectedActions: stats.rejected,
    final: state.nations.map((n) => ({
      id: n.id,
      government: n.government,
      provinces: n.provinces.length,
      population: n.population,
      treasury: n.resources.treasury,
      industryCivilian: n.resources.industry.civilian,
      industryMilitary: n.resources.industry.military,
      stability: n.resources.stability,
      warSupport: n.resources.warSupport,
      politicalCapital: n.resources.politicalCapital,
    })),
  };
}

export function formatSummary(s: Summary): string {
  const f = (n: number, d = 2): string => n.toFixed(d);
  const lines = [
    `Seed ${s.seed}, ${s.nations} nations, ${s.ticks} ticks (${s.startDate} -> ${s.endDate})`,
    `State hash ${s.stateHash}`,
    `Stability: min ${f(s.stability.min)}  mean ${f(s.stability.mean)}  max ${f(s.stability.max)}  (lowest ever ${f(s.stability.minEver)})`,
    `War support mean ${f(s.warSupport.mean)}  tension mean ${f(s.meanTension)}`,
    `AI decisions ${s.decisions.total}, of which changes ${s.decisions.changes} (${f(s.decisions.changeRate * 100, 1)}%), rejected actions ${s.rejectedActions}`,
    '',
    'id    gov            prov   pop   treasury  civ.ind  mil.ind  stab  warsup  pol.cap',
    ...s.final.map(
      (n) =>
        `${n.id}  ${n.government.padEnd(13)} ${String(n.provinces).padStart(4)} ${f(n.population, 1).padStart(5)} ${f(n.treasury, 1).padStart(9)} ${f(n.industryCivilian, 1).padStart(8)} ${f(n.industryMilitary, 1).padStart(8)}  ${f(n.stability)}  ${f(n.warSupport)}   ${f(n.politicalCapital, 1).padStart(6)}`,
    ),
  ];
  return lines.join('\n');
}
