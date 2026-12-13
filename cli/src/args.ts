import { parseArgs } from 'node:util';
import type { TickLength } from '@nationbox/sim';

export interface CliOptions {
  seed: number;
  nations: number;
  provinces: number | undefined;
  years: number;
  tick: TickLength;
  start: string | undefined;
  startYear: number | undefined;
  backstoryYears: number | undefined;
  out: string | undefined;
  logEvery: number;
  load: string | undefined;
  save: string | undefined;
  quiet: boolean;
}

export const USAGE = `Usage: pnpm sim -- [options]

  --seed <n>        world seed (default 1)
  --nations <n>     number of nations, at least 2 (default 6)
  --provinces <n>   target province count (default: 12.5 per nation)
  --years <n>       years to simulate (default 50)
  --tick <day|week> tick length (default day)
  --start <date>    start date YYYY-MM-DD (default 1946-01-01)
  --start-year <y>  start on 1 January of this year (also picks the era)
  --backstory-years <n>  years of history before the start (default 30; 0 = none)
  --out <dir>       output directory for ticks.csv, decisions.jsonl, summary.json
                    (default runs/seed-<seed>; use --out none to skip files)
  --log-every <n>   write one ticks.csv row per nation every n ticks (default 1)
  --load <file>     continue from a saved game instead of generating a world
  --save <file>     write the final game state to this file
  --quiet           suppress the summary printout
  --help            show this help
`;

function intOption(name: string, raw: string | undefined, fallback: number, min: number): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`--${name} must be an integer >= ${min}, got "${raw}"`);
  }
  return value;
}

/** Parse argv (without node and script). Returns null when help was requested. */
export function parseCli(argv: string[]): CliOptions | null {
  const { values } = parseArgs({
    args: argv.filter((a) => a !== '--'),
    options: {
      seed: { type: 'string' },
      nations: { type: 'string' },
      provinces: { type: 'string' },
      years: { type: 'string' },
      tick: { type: 'string' },
      start: { type: 'string' },
      'start-year': { type: 'string' },
      'backstory-years': { type: 'string' },
      out: { type: 'string' },
      'log-every': { type: 'string' },
      load: { type: 'string' },
      save: { type: 'string' },
      quiet: { type: 'boolean' },
      help: { type: 'boolean' },
    },
    strict: true,
  });
  if (values.help) return null;
  const tick = values.tick ?? 'day';
  if (tick !== 'day' && tick !== 'week')
    throw new Error(`--tick must be day or week, got "${tick}"`);
  const seed = intOption('seed', values.seed, 1, Number.MIN_SAFE_INTEGER);
  return {
    seed,
    nations: intOption('nations', values.nations, 6, 2),
    provinces:
      values.provinces === undefined ? undefined : intOption('provinces', values.provinces, 6, 6),
    years: intOption('years', values.years, 50, 1),
    tick,
    start: values.start,
    startYear:
      values['start-year'] === undefined
        ? undefined
        : intOption('start-year', values['start-year'], 1946, 1900),
    backstoryYears:
      values['backstory-years'] === undefined
        ? undefined
        : intOption('backstory-years', values['backstory-years'], 30, 0),
    out: values.out ?? `runs/seed-${seed}`,
    logEvery: intOption('log-every', values['log-every'], 1, 1),
    load: values.load,
    save: values.save,
    quiet: values.quiet ?? false,
  };
}
