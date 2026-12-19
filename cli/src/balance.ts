import { parseArgs } from 'node:util';
import { TARGET_BANDS, inBand, measure } from './balanceMetrics';
import type { BalanceMetrics } from './balanceMetrics';

const COLUMNS: {
  key: keyof typeof TARGET_BANDS | string;
  label: string;
  get: (m: BalanceMetrics) => number;
  digits: number;
}[] = [
  { key: 'stabilityMean', label: 'stab.mean', get: (m) => m.stabilityMean, digits: 2 },
  { key: 'stabilityMinEver', label: 'stab.min', get: (m) => m.stabilityMinEver, digits: 2 },
  { key: 'priceAtCapWorst', label: 'cap%', get: (m) => m.priceAtCapWorst * 100, digits: 1 },
  { key: 'reservesLeft', label: 'reserves%', get: (m) => m.reservesLeft * 100, digits: 0 },
  { key: 'techsFinal', label: 'techs', get: (m) => m.techsFinal, digits: 1 },
  { key: 'researchShare', label: 'res.share', get: (m) => m.researchShare, digits: 3 },
  { key: 'tradeShare', label: 'trade%', get: (m) => m.tradeShare * 100, digits: 1 },
  { key: 'treasuryYears', label: 'cash-yrs', get: (m) => m.treasuryYears, digits: 2 },
  { key: 'zeroTreasuryShare', label: 'zero$%', get: (m) => m.zeroTreasuryShare * 100, digits: 0 },
  { key: 'maxGrowth', label: 'growth', get: (m) => m.maxGrowth, digits: 2 },
  { key: 'rejected', label: 'rej', get: (m) => m.rejected, digits: 0 },
  { key: 'warsStarted', label: 'wars', get: (m) => m.warsStarted, digits: 0 },
  { key: 'warYears', label: 'war-yrs', get: (m) => m.warYears, digits: 1 },
  { key: 'defaults', label: 'dflt', get: (m) => m.defaults, digits: 0 },
  { key: 'debtRatio', label: 'debt/rev', get: (m) => m.debtRatio, digits: 2 },
  { key: 'plots', label: 'plots', get: (m) => m.plots, digits: 0 },
  { key: 'coups', label: 'coups', get: (m) => m.coups, digits: 0 },
  { key: 'failedCoups', label: 'failed', get: (m) => m.failedCoups, digits: 0 },
  { key: 'backslides', label: 'slide', get: (m) => m.backslides, digits: 0 },
  { key: 'democratisations', label: 'demo', get: (m) => m.democratisations, digits: 0 },
  { key: 'emergencies', label: 'emerg', get: (m) => m.emergencies, digits: 0 },
  { key: 'selfCoups', label: 'scoup', get: (m) => m.selfCoups, digits: 0 },
  { key: 'revolutions', label: 'revol', get: (m) => m.revolutions, digits: 0 },
  { key: 'annexed', label: 'annex', get: (m) => m.annexed, digits: 0 },
];

const SCALE: Record<string, number> = {
  priceAtCapWorst: 100,
  reservesLeft: 100,
  tradeShare: 100,
  zeroTreasuryShare: 100,
};

export function formatTable(rows: BalanceMetrics[]): string {
  const header = ['seed', ...COLUMNS.map((c) => c.label)];
  const lines: string[][] = [header];
  const bad = new Set<string>();
  for (const m of rows) {
    lines.push([
      String(m.seed),
      ...COLUMNS.map((c) => {
        const text = c.get(m).toFixed(c.digits);
        const band = TARGET_BANDS[c.key];
        const raw = c.get(m) / (SCALE[c.key] ?? 1);
        if (!inBand(raw, band)) {
          bad.add(c.key);
          return text + '*';
        }
        return text;
      }),
    ]);
  }
  const widths = header.map((_, i) => Math.max(...lines.map((l) => (l[i] ?? '').length)));
  const out = lines.map((l) => l.map((c, i) => c.padStart(widths[i] ?? 0)).join('  '));
  out.splice(1, 0, widths.map((w) => '-'.repeat(w)).join('  '));
  out.push('', `* = outside target band. Metrics with misses: ${[...bad].join(', ') || 'none'}`);
  return out.join('\n');
}

function main(): void {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((a) => a !== '--'),
    options: { seeds: { type: 'string' }, years: { type: 'string' }, nations: { type: 'string' } },
  });
  const seeds = (values.seeds ?? '1,2,3,4,5,6,7,8').split(',').map(Number);
  const years = Number(values.years ?? 50);
  const nations = Number(values.nations ?? 6);
  const rows = seeds.map((seed) => measure({ seed, years, nations }));
  console.log(formatTable(rows));
}

main();
