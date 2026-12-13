import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  assignNations,
  generateWorld,
  nationSeaRoutes,
  RESOURCE_IDS,
  seaRoutePath,
  worldgenParams,
} from '@nationbox/sim';
import type { WorldMap } from '@nationbox/sim';
import { renderSvg } from './svg';
import type { ColourMode } from './svg';

const USAGE = `Usage: pnpm world -- [options]

  --seed <n>        world seed (default 1)
  --provinces <n>   target province count (default ${worldgenParams.defaults.provinces})
  --land <ratio>    land ratio 0.1-0.8 (default ${worldgenParams.defaults.landRatio})
  --continents <n>  continent count (default ${worldgenParams.defaults.continents})
  --nations <n>     split into this many nations and print them (default 6)
  --colour <mode>   biome, province, nation, resources or culture (default biome; nation implies political view)
  --lanes           draw the shortest sea route between each pair of nations that do not share a border
  --out <file>      SVG output (default runs/world-seed-<seed>.svg, "none" to skip)
  --help            show this help
`;

/** Gini coefficient of non-negative values: 0 even, near 1 concentrated. */
function gini(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const total = v.reduce((a, b) => a + b, 0);
  if (total === 0 || v.length === 0) return 0;
  let weighted = 0;
  v.forEach((x, i) => (weighted += (i + 1) * x));
  return (2 * weighted) / (v.length * total) - (v.length + 1) / v.length;
}

function describe(map: WorldMap): string {
  const land = map.cellProvince.filter((c) => c >= 0).length;
  const sizes = map.provinces.map((p) => p.cells).sort((a, b) => a - b);
  const lines = [
    `Seed ${map.meta.seed} (attempt ${map.meta.attempt + 1}): ${map.width}x${map.height} cells, ${(
      (land / map.cellProvince.length) *
      100
    ).toFixed(0)}% land, ${map.landmasses} landmasses`,
    `${map.provinces.length} provinces (requested ${map.meta.requestedProvinces}); cells per province min ${sizes[0]}, median ${sizes[Math.floor(sizes.length / 2)]}, max ${sizes[sizes.length - 1]}`,
    `Neighbours per province: ${(map.provinces.reduce((a, p) => a + p.neighbours.length, 0) / map.provinces.length).toFixed(1)} on average; sea links: ${map.provinces.reduce((a, p) => a + p.seaLinks.length, 0) / 2}`,
    `Population: ${map.provinces.reduce((a, p) => a + p.population, 0).toFixed(1)}M in total`,
    '',
    'resource      total   provinces with any   unevenness (Gini)',
    ...RESOURCE_IDS.map((r) => {
      const vals = map.provinces.map((p) => p.resources[r]);
      const total = vals.reduce((a, b) => a + b, 0);
      return `${r.padEnd(12)} ${total.toFixed(0).padStart(7)} ${String(vals.filter((v) => v > 0).length).padStart(10)}/${map.provinces.length} ${gini(vals).toFixed(2).padStart(15)}`;
    }),
  ];
  return lines.join('\n');
}

function main(): void {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((a) => a !== '--'),
    options: {
      seed: { type: 'string' },
      provinces: { type: 'string' },
      land: { type: 'string' },
      continents: { type: 'string' },
      nations: { type: 'string' },
      colour: { type: 'string' },
      lanes: { type: 'boolean' },
      out: { type: 'string' },
      help: { type: 'boolean' },
    },
    strict: true,
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const seed = Number(values.seed ?? 1);
  const colour = (values.colour ?? 'biome') as ColourMode;
  if (
    colour !== 'biome' &&
    colour !== 'province' &&
    colour !== 'nation' &&
    colour !== 'resources' &&
    colour !== 'culture'
  ) {
    throw new Error('--colour must be biome, province, nation, resources or culture');
  }
  const { map, rejected } = generateWorld({
    seed,
    ...(values.provinces ? { provinces: Number(values.provinces) } : {}),
    ...(values.land ? { landRatio: Number(values.land) } : {}),
    ...(values.continents ? { continents: Number(values.continents) } : {}),
  });
  const nationCount = Number(values.nations ?? worldgenParams.defaults.nations);
  const layout = assignNations(map, nationCount);
  console.log(describe(map));
  console.log('\nculture         sound set   provinces  sample names');
  for (const c of map.cultures) {
    const own = map.provinces.filter((pr) => pr.culture === c.id);
    console.log(
      `${c.name.padEnd(15)} ${c.soundSet.padEnd(11)} ${String(own.length).padStart(9)}  ${own
        .slice(0, 4)
        .map((pr) => pr.name)
        .join(', ')}`,
    );
  }
  console.log('\nnation  tier    provinces  population  capital');
  layout.nations.forEach((n, i) => {
    const pop = n.provinces.reduce((a, p) => a + (map.provinces[p]?.population ?? 0), 0);
    console.log(
      `n${String(i + 1).padStart(3, '0')}    ${n.tier.padEnd(7)} ${String(n.provinces.length).padStart(9)} ${pop.toFixed(1).padStart(10)}M  ${map.provinces[n.capital]?.name ?? ''}`,
    );
  });
  if (rejected.length > 0)
    console.log(`\nRejected ${rejected.length} attempt(s) first: ${rejected[0]?.[0] ?? ''}`);
  const out = values.out ?? `runs/world-seed-${seed}.svg`;
  if (out !== 'none') {
    const path = resolve(process.env['INIT_CWD'] ?? process.cwd(), out);
    mkdirSync(dirname(path), { recursive: true });
    const lanes: { x: number; y: number }[][] = [];
    if (values.lanes) {
      const borders = new Set<number>();
      for (const p of map.provinces) {
        for (const n of p.neighbours) {
          const a = layout.owner[p.id] as number;
          const b = layout.owner[n.id] as number;
          if (a < b) borders.add(a * 1000 + b);
        }
      }
      for (const [key, route] of nationSeaRoutes(map.provinces, layout.owner)) {
        if (borders.has(key)) continue;
        const path = seaRoutePath(map, route.from, route.to);
        if (path) lanes.push(path);
      }
    }
    writeFileSync(path, renderSvg(map, colour, layout.owner, lanes));
    console.log(`\nMap written to ${path}`);
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
