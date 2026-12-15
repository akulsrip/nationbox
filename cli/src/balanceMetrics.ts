import {
  DAYS_PER_TICK,
  createWorld,
  defaultContent,
  liveNations,
  stepWithAi,
} from '@nationbox/sim';
import type { Content, GameState, ProvinceState, TradedResource } from '@nationbox/sim';

/** Metrics of one run, compared against the target bands in docs/balance.md. */
export interface BalanceMetrics {
  seed: number;
  years: number;
  stabilityMean: number;
  stabilityMinEver: number;
  /** Share of monthly samples (per resource and nation-free) with the world price at its cap. */
  priceAtCap: Record<TradedResource, number>;
  priceAtCapWorst: number;
  /** Share of the initial finite reserves (ore, fuel, uranium, rare) left at the end. */
  reservesLeft: number;
  techsGained: number;
  techsFinal: number;
  researchShare: number;
  /** Annualised value of goods traded divided by total output, averaged over the run. */
  tradeShare: number;
  zeroTreasuryShare: number;
  /** Median treasury at the end, in years of revenue. */
  treasuryYears: number;
  /** Largest final-over-start output ratio of any nation. */
  maxGrowth: number;
  rejected: number;
  /** Wars begun during the run, and their combined length in years. */
  warsStarted: number;
  warYears: number;
  /** Bond defaults during the run, and mean debt over revenue at the end. */
  defaults: number;
  debtRatio: number;
  /** Coup conspiracies begun, coups that succeeded and attempts that failed. */
  plots: number;
  coups: number;
  failedCoups: number;
  /** Democracies that suspended elections (not by coup) and states that became democratic. */
  backslides: number;
  democratisations: number;
  /** Emergencies declared, self-coups attempted and revolutions that took power. */
  emergencies: number;
  selfCoups: number;
  revolutions: number;
  /** Nations annexed (by peace terms or by absorbing a puppet). */
  annexed: number;
}

export interface Band {
  min?: number;
  max?: number;
}

/** PLACEHOLDER target bands, agreed with Luka (see docs/balance.md). */
export const TARGET_BANDS: Record<string, Band> = {
  stabilityMean: { min: 0.4, max: 0.6 },
  stabilityMinEver: { min: 0.25 },
  priceAtCapWorst: { max: 0.05 },
  reservesLeft: { min: 0.2, max: 0.5 },
  techsFinal: { min: 15, max: 22 },
  tradeShare: { min: 0.04, max: 0.15 },
  zeroTreasuryShare: { max: 1 / 3 },
  treasuryYears: { min: 0.3, max: 1.5 },
  maxGrowth: { max: 3 },
  rejected: { max: 0 },
  warsStarted: { max: 12 },
};

export function inBand(value: number, band: Band | undefined): boolean {
  if (!band) return true;
  return (
    (band.min === undefined || value >= band.min) && (band.max === undefined || value <= band.max)
  );
}

const TRADED: TradedResource[] = ['food', 'timber', 'ore', 'fuel'];
const FINITE = ['ore', 'fuel', 'uranium', 'rareMetals'] as const;

function reservesFraction(state: GameState): number {
  let initial = 0;
  let left = 0;
  for (const r of FINITE) {
    state.map.provinces.forEach((p, i) => {
      initial += p.resources[r];
      left += (state.provinceState[i] as ProvinceState).reserves[r];
    });
  }
  return initial > 0 ? left / initial : 0;
}

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

export interface RunOptions {
  seed: number;
  years: number;
  nations?: number;
  content?: Content;
}

/** Run one headless AI-only game and collect balance metrics. */
export function measure(opts: RunOptions): BalanceMetrics {
  const content = opts.content ?? defaultContent;
  let state = createWorld({ seed: opts.seed, nations: opts.nations ?? 6 }, content);
  const dpt = DAYS_PER_TICK[state.config.tickLength];
  const yearsPerTick = dpt / 365;
  const ticks = Math.ceil((opts.years * 365) / dpt);
  const sampleEvery = Math.max(1, Math.round(30 / dpt));
  const startTechs = liveNations(state).map((n) => n.research.techs.length);
  const startOutput = liveNations(state).map((n) => Math.max(1e-9, n.lastTick.output));
  const caps = Object.fromEntries(
    TRADED.map((r) => [
      r,
      content.balance.market.basePrice[r] * content.balance.market.maxPriceFactor * 0.999,
    ]),
  ) as Record<TradedResource, number>;
  const atCap = Object.fromEntries(TRADED.map((r) => [r, 0])) as Record<TradedResource, number>;
  const stability: number[] = [];
  const researchShares: number[] = [];
  const tradeShares: number[] = [];
  let samples = 0;
  let minEver = 1;
  let rejected = 0;
  const seenWars = new Set<string>();
  let warYears = 0;
  let plots = 0;
  let coups = 0;
  let failedCoups = 0;
  let backslides = 0;
  let democratisations = 0;
  let emergencies = 0;
  let selfCoups = 0;
  let revolutions = 0;
  let annexed = 0;
  for (let t = 0; t < ticks; t++) {
    const step = stepWithAi(state, content);
    const before = state;
    state = step.state;
    for (const n of state.nations) {
      const was = before.nations.find((x) => x.id === n.id);
      if (!was) continue;
      if (n.defunct && !was.defunct) annexed += 1;
      if (n.defunct) continue;
      if (was.conspiracy.stage === 0 && n.conspiracy.stage > 0) plots += 1;
      if (n.leader.cause === 'coup' && n.leader.name !== was.leader.name) coups += 1;
      if (n.conspiracy.lastFailed !== was.conspiracy.lastFailed) failedCoups += 1;
      if (was.government === 'democracy' && n.government === 'authoritarian') {
        if (n.leader.cause !== 'coup' || n.leader.name === was.leader.name) backslides += 1;
      }
      if (was.government === 'authoritarian' && n.government === 'democracy') democratisations += 1;
      if (n.emergency && !was.emergency) emergencies += 1;
      if (n.lastSelfCoup !== was.lastSelfCoup) selfCoups += 1;
      if (n.leader.cause === 'revolution' && n.leader.name !== was.leader.name) revolutions += 1;
    }
    for (const w of state.wars) seenWars.add(w.id);
    warYears += (state.wars.length * dpt) / 365;
    rejected += step.events.filter((e) => e.type === 'actionRejected').length;
    for (const n of liveNations(state)) minEver = Math.min(minEver, n.resources.stability);
    if (state.tick % sampleEvery !== 0) continue;
    samples += 1;
    for (const r of TRADED) if (state.market.price[r] >= caps[r]) atCap[r] += 1;
    for (const n of liveNations(state)) {
      stability.push(n.resources.stability);
      researchShares.push(n.policy.budget.research);
    }
    const output = liveNations(state).reduce((a, n) => a + n.lastTick.output, 0);
    const traded = state.relations.reduce((a, r) => a + r.trade, 0) / yearsPerTick;
    if (output > 0) tradeShares.push(traded / output);
  }
  const share = (r: TradedResource): number => atCap[r] / Math.max(1, samples);
  const priceAtCap = Object.fromEntries(TRADED.map((r) => [r, share(r)])) as Record<
    TradedResource,
    number
  >;
  const techs = liveNations(state).map((n) => n.research.techs.length);
  return {
    seed: opts.seed,
    years: opts.years,
    stabilityMean: mean(stability),
    stabilityMinEver: minEver,
    priceAtCap,
    priceAtCapWorst: Math.max(...Object.values(priceAtCap)),
    reservesLeft: reservesFraction(state),
    techsGained: mean(techs.map((x, i) => x - (startTechs[i] ?? 0))),
    techsFinal: mean(techs),
    researchShare: mean(researchShares),
    tradeShare: mean(tradeShares),
    treasuryYears: median(
      liveNations(state).map((n) => n.resources.treasury / Math.max(1, n.lastTick.revenue)),
    ),
    zeroTreasuryShare:
      liveNations(state).filter((n) => n.resources.treasury <= 0.01 * n.lastTick.output).length /
      liveNations(state).length,
    maxGrowth: Math.max(
      ...liveNations(state).map((n, i) => n.lastTick.output / (startOutput[i] ?? 1)),
    ),
    rejected,
    warsStarted: seenWars.size,
    warYears,
    defaults: liveNations(state).reduce((a, n) => a + n.debt.defaults, 0),
    plots,
    coups,
    failedCoups,
    backslides,
    democratisations,
    emergencies,
    selfCoups,
    revolutions,
    annexed,
    debtRatio: mean(
      liveNations(state).map((n) => n.debt.principal / Math.max(1, n.lastTick.revenue)),
    ),
  };
}
