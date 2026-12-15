import { mkdirSync, readFileSync, writeFileSync, createWriteStream } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  createWorld,
  defaultContent,
  formatDate,
  loadState,
  saveState,
  stateHash,
  stepWithAi,
  totalForces,
  warsOf,
  DAYS_PER_TICK,
  liveNations,
} from '@nationbox/sim';
import type { GameState } from '@nationbox/sim';
import { parseCli, USAGE } from './args';
import { formatSummary, StatsCollector, summarise } from './stats';

const TICK_COLUMNS = [
  'tick',
  'date',
  'nation',
  'government',
  'population',
  'treasury',
  'industry_civilian',
  'industry_military',
  'manpower',
  'political_capital',
  'stability',
  'war_support',
  'tax_rate',
  'budget_military',
  'budget_welfare',
  'budget_infrastructure',
  'budget_research',
  'techs',
  'divisions',
  'wars',
  'output',
  'revenue',
  'max_tension',
  'coverage',
  'food_sat',
  'timber_sat',
  'ore_sat',
  'fuel_sat',
  'civilian_factor',
  'land_health',
  'trade_balance',
  'dep_food',
  'dep_timber',
  'dep_ore',
  'dep_fuel',
  'price_food',
  'price_timber',
  'price_ore',
  'price_fuel',
  ...['military', 'business', 'workers', 'ideological', 'regional'].flatMap((f) => [
    `${f}_approval`,
    `${f}_power`,
  ]),
];

function csvRows(state: GameState): string[] {
  const num = (n: number): string => String(Math.round(n * 1e6) / 1e6);
  return liveNations(state).map((n) => {
    const r = n.resources;
    const cells: (string | number)[] = [
      state.tick,
      formatDate(state.date),
      n.id,
      n.government,
      num(n.population),
      num(r.treasury),
      num(r.industry.civilian),
      num(r.industry.military),
      num(r.manpower),
      num(r.politicalCapital),
      num(r.stability),
      num(r.warSupport),
      num(n.policy.taxRate),
      num(n.policy.budget.military),
      num(n.policy.budget.welfare),
      num(n.policy.budget.infrastructure),
      num(n.policy.budget.research),
      n.research.techs.length,
      num(totalForces(n)),
      warsOf(state, n.id).length,
      num(n.lastTick.output),
      num(n.lastTick.revenue),
      num(n.lastTick.maxTension),
      num(n.lastTick.resources.coverage),
      num(n.lastTick.resources.satisfaction.food),
      num(n.lastTick.resources.satisfaction.timber),
      num(n.lastTick.resources.satisfaction.ore),
      num(n.lastTick.resources.satisfaction.fuel),
      num(n.lastTick.resources.civilianFactor),
      num(n.lastTick.resources.health),
      num(n.lastTick.trade.balance),
      num(n.lastTick.trade.dependence.food),
      num(n.lastTick.trade.dependence.timber),
      num(n.lastTick.trade.dependence.ore),
      num(n.lastTick.trade.dependence.fuel),
      num(state.market.price.food),
      num(state.market.price.timber),
      num(state.market.price.ore),
      num(state.market.price.fuel),
      ...n.factions.flatMap((f) => [num(f.approval), num(f.power)]),
    ];
    return cells.join(',');
  });
}

/** Relative paths resolve against where the user ran the command (pnpm changes cwd to cli/). */
const resolveUserPath = (p: string): string => resolve(process.env['INIT_CWD'] ?? process.cwd(), p);

function main(): void {
  const opts = parseCli(process.argv.slice(2));
  if (!opts) {
    console.log(USAGE);
    return;
  }

  let state: GameState = opts.load
    ? loadState(readFileSync(resolveUserPath(opts.load), 'utf8'))
    : createWorld(
        {
          seed: opts.seed,
          nations: opts.nations,
          ...(opts.provinces ? { provinces: opts.provinces } : {}),
          tickLength: opts.tick,
          ...(opts.start
            ? { startDate: opts.start }
            : opts.startYear
              ? { startDate: `${opts.startYear}-01-01` }
              : {}),
          ...(opts.backstoryYears !== undefined ? { backstoryYears: opts.backstoryYears } : {}),
        },
        defaultContent,
      );
  const startDate = formatDate(state.date);
  const ticksToRun = Math.ceil((opts.years * 365) / DAYS_PER_TICK[state.config.tickLength]);
  const endTick = state.tick + ticksToRun;

  const outDir = opts.out && opts.out !== 'none' ? resolveUserPath(opts.out) : undefined;
  let ticksOut: ReturnType<typeof createWriteStream> | undefined;
  let decisionsOut: ReturnType<typeof createWriteStream> | undefined;
  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    ticksOut = createWriteStream(join(outDir, 'ticks.csv'));
    decisionsOut = createWriteStream(join(outDir, 'decisions.jsonl'));
    ticksOut.write(TICK_COLUMNS.join(',') + '\n');
  }

  const stats = new StatsCollector();
  if (ticksOut && state.tick % opts.logEvery === 0)
    ticksOut.write(csvRows(state).join('\n') + '\n');
  while (state.tick < endTick) {
    const step = stepWithAi(state, defaultContent);
    state = step.state;
    stats.rejected += step.events.filter((e) => e.type === 'actionRejected').length;
    stats.resignations += step.events.filter((e) => e.type === 'ministerResigned').length;
    for (const d of step.decisions) {
      stats.decisions += 1;
      if (!d.choice.startsWith('hold')) stats.changes += 1;
      decisionsOut?.write(JSON.stringify(d) + '\n');
    }
    stats.observe(state);
    if (ticksOut && state.tick % opts.logEvery === 0)
      ticksOut.write(csvRows(state).join('\n') + '\n');
  }
  ticksOut?.end();
  decisionsOut?.end();

  const summary = summarise(state, stats, startDate, formatDate(state.date), stateHash(state));
  if (outDir) writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  if (opts.save) {
    const savePath = resolveUserPath(opts.save);
    mkdirSync(dirname(savePath), { recursive: true });
    writeFileSync(savePath, saveState(state));
  }
  if (!opts.quiet) {
    console.log(formatSummary(summary));
    if (outDir)
      console.log(`\nLogs written to ${outDir}/ (ticks.csv, decisions.jsonl, summary.json)`);
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
