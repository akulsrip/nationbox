import {
  claimedShare,
  defaultContent,
  minorityShare,
  stateName,
  totalForces,
  liveNations,
} from '@nationbox/sim';
import { DAYS_PER_TICK } from '@nationbox/sim';
import type { GameState, ProvinceState } from '@nationbox/sim';

export interface NationSummary {
  id: string;
  name: string;
  government: string;
  provinces: number;
  population: number;
  treasury: number;
  industryCivilian: number;
  industryMilitary: number;
  stability: number;
  warSupport: number;
  politicalCapital: number;
  coverage: number;
  foodSatisfaction: number;
  civilianFactor: number;
  tradeBalance: number;
  importDependence: number;
  techs: number;
  divisions: number;
  minorityShare: number;
  unrest: number;
  claimsHeld: number;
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
  ministerResignations: number;
  wars: { started: number; ended: number; ongoing: number; warYears: number };
  /** Share of the initial finite reserves still in the ground, world-wide. */
  market: {
    prices: Record<'food' | 'timber' | 'ore' | 'fuel', number>;
    deals: number;
    embargoes: number;
    relations: number;
    tradeNeighbours: number;
    tradeSeaRoutes: number;
  };
  reservesRemaining: Record<'ore' | 'fuel' | 'uranium' | 'rareMetals', number>;
  final: NationSummary[];
}

/** Running aggregates collected while the simulation steps. */
export class StatsCollector {
  minStabilityEver = 1;
  decisions = 0;
  changes = 0;
  rejected = 0;
  resignations = 0;
  warsStarted = 0;
  warsEnded = 0;
  /** Years of war summed over all wars. */
  warYears = 0;
  private knownWars = new Set<string>();
  /** Money value of goods traded over the whole run, by land/strait neighbours versus sea routes. */
  tradeNeighbours = 0;
  tradeSeaRoutes = 0;

  observe(state: GameState): void {
    const live = new Set(state.wars.map((w) => w.id));
    for (const id of live) {
      if (!this.knownWars.has(id)) {
        this.knownWars.add(id);
        this.warsStarted += 1;
      }
    }
    for (const id of [...this.knownWars]) {
      if (!live.has(id)) {
        this.knownWars.delete(id);
        this.warsEnded += 1;
      }
    }
    this.warYears += (state.wars.length * DAYS_PER_TICK[state.config.tickLength]) / 365;
    for (const r of state.relations) {
      if (r.border > 0 || r.seaLinks > 0) this.tradeNeighbours += r.trade;
      else this.tradeSeaRoutes += r.trade;
    }
    for (const n of liveNations(state)) {
      if (n.resources.stability < this.minStabilityEver)
        this.minStabilityEver = n.resources.stability;
    }
  }
}

function reservesRemaining(state: GameState): Summary['reservesRemaining'] {
  const out = { ore: 0, fuel: 0, uranium: 0, rareMetals: 0 };
  for (const r of ['ore', 'fuel', 'uranium', 'rareMetals'] as const) {
    let initial = 0;
    let left = 0;
    state.map.provinces.forEach((p, i) => {
      initial += p.resources[r];
      left += (state.provinceState[i] as ProvinceState).reserves[r];
    });
    out[r] = initial > 0 ? left / initial : 0;
  }
  return out;
}

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

export function summarise(
  state: GameState,
  stats: StatsCollector,
  startDate: string,
  endDate: string,
  hash: string,
): Summary {
  const st = liveNations(state).map((n) => n.resources.stability);
  return {
    seed: state.seed,
    nations: liveNations(state).length,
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
    warSupport: { mean: mean(liveNations(state).map((n) => n.resources.warSupport)) },
    meanTension: mean(state.relations.map((r) => r.tension)),
    decisions: {
      total: stats.decisions,
      changes: stats.changes,
      changeRate: stats.decisions ? stats.changes / stats.decisions : 0,
    },
    rejectedActions: stats.rejected,
    ministerResignations: stats.resignations,
    wars: {
      started: stats.warsStarted,
      ended: stats.warsEnded,
      ongoing: state.wars.length,
      warYears: stats.warYears,
    },
    market: {
      prices: { ...state.market.price },
      deals: state.relations.filter((r) => r.deal).length,
      embargoes: state.relations.filter((r) => r.embargo !== null).length,
      relations: state.relations.length,
      tradeNeighbours: stats.tradeNeighbours,
      tradeSeaRoutes: stats.tradeSeaRoutes,
    },
    reservesRemaining: reservesRemaining(state),
    final: liveNations(state).map((n) => ({
      id: n.id,
      name: stateName(n, defaultContent),
      government: n.government,
      provinces: n.provinces.length,
      population: n.population,
      treasury: n.resources.treasury,
      industryCivilian: n.resources.industry.civilian,
      industryMilitary: n.resources.industry.military,
      stability: n.resources.stability,
      warSupport: n.resources.warSupport,
      politicalCapital: n.resources.politicalCapital,
      coverage: n.lastTick.resources.coverage,
      foodSatisfaction: n.lastTick.resources.satisfaction.food,
      civilianFactor: n.lastTick.resources.civilianFactor,
      tradeBalance: n.lastTick.trade.balance,
      importDependence: mean(Object.values(n.lastTick.trade.dependence)),
      techs: n.research.techs.length,
      divisions: totalForces(n),
      minorityShare: minorityShare(state, n),
      unrest: n.lastTick.unrest,
      claimsHeld: liveNations(state).reduce((a, o) => a + claimedShare(state, o, n), 0),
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
    `Reserves left: ${(['ore', 'fuel', 'uranium', 'rareMetals'] as const).map((r) => `${r} ${f(s.reservesRemaining[r] * 100, 0)}%`).join(', ')}`,
    `Market: prices ${Object.entries(s.market.prices)
      .map(([k, v]) => `${k} ${f(v)}`)
      .join(
        ', ',
      )}; deals ${s.market.deals}/${s.market.relations}, embargoes ${s.market.embargoes}; trade value over the run: neighbours ${f(s.market.tradeNeighbours, 0)}, sea routes ${f(s.market.tradeSeaRoutes, 0)}`,
    `AI decisions ${s.decisions.total}, of which changes ${s.decisions.changes} (${f(s.decisions.changeRate * 100, 1)}%), rejected actions ${s.rejectedActions}, minister resignations ${s.ministerResignations}`,
    `Wars: started ${s.wars.started}, ended ${s.wars.ended}, ongoing ${s.wars.ongoing}, ${f(s.wars.warYears, 1)} war-years in total`,
    '',
    'id    name                                 gov            prov   pop   treasury  civ.ind  mil.ind  stab  warsup  pol.cap  cover  food  inputs  trade  imp.dep  minor  unrest  claims  techs  divs',
    ...s.final.map(
      (n) =>
        `${n.id}  ${n.name.padEnd(36)} ${n.government.padEnd(13)} ${String(n.provinces).padStart(4)} ${f(n.population, 1).padStart(5)} ${f(n.treasury, 1).padStart(9)} ${f(n.industryCivilian, 1).padStart(8)} ${f(n.industryMilitary, 1).padStart(8)}  ${f(n.stability)}  ${f(n.warSupport)}   ${f(n.politicalCapital, 1).padStart(6)}  ${f(n.coverage)}  ${f(n.foodSatisfaction)}  ${f(n.civilianFactor)}   ${f(n.tradeBalance, 1).padStart(6)}  ${f(n.importDependence)}   ${f(n.minorityShare)}   ${f(n.unrest)}   ${f(n.claimsHeld)}   ${String(n.techs).padStart(3)}  ${f(n.divisions, 1).padStart(5)}`,
    ),
  ];
  return lines.join('\n');
}
