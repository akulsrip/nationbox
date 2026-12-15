import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import qrcode from 'qrcode-terminal';
import { DEFAULT_PORT, lanAddresses, readSave, startHost } from './host';

/** `pnpm host [-- --port 5174 --seed 42 --nations 6 --year 1946 --room ABCD --load file.json]` */
const { values } = parseArgs({
  // `pnpm host -- --port 6000` passes the `--` through; accept both spellings.
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: {
    port: { type: 'string', default: String(DEFAULT_PORT) },
    room: { type: 'string' },
    seed: { type: 'string' },
    nations: { type: 'string', default: '6' },
    year: { type: 'string' },
    load: { type: 'string' },
    saves: { type: 'string' },
    grace: { type: 'string', default: '60' },
    countdown: { type: 'string', default: '10' },
    help: { type: 'boolean', default: false },
  },
});

if (values.help) {
  console.log(`NationBox LAN host

  --port N        TCP port (default ${DEFAULT_PORT})
  --room CODE     room code (default: 4 random letters)
  --seed N        world seed (default: random)
  --nations N     number of nations (default 6)
  --year YYYY     start year (default 1946)
  --load FILE     continue a save file (multiplayer saves keep the seats)
  --saves DIR     where save files go (default ./saves)
  --grace S       seconds before the AI covers a disconnected player (default 60)
  --countdown S   start countdown once everyone is ready (default 10)`);
  process.exit(0);
}

// pnpm runs scripts inside the package folder; paths the user typed are relative to where they ran it.
const cwd = process.env.INIT_CWD ?? process.cwd();
const webRoot = fileURLToPath(new URL('../../web/dist', import.meta.url));
if (!existsSync(resolve(webRoot, 'index.html'))) {
  console.warn('The web app is not built yet: run `pnpm web:build` (or start with `pnpm host`).');
}

/** A number option, or exit with a readable error (NaN would mean an instant AI cover, etc.). */
function numberOption(name: string, text: string | undefined, min: number, max: number): number {
  const n = Number(text);
  if (text === undefined || !Number.isFinite(n) || n < min || n > max) {
    console.error(`--${name} must be a number from ${min} to ${max} (got "${String(text)}").`);
    process.exit(2);
  }
  return n;
}

for (const [name, min, max] of [
  ['port', 0, 65535],
  ['nations', 2, 16],
  ['grace', 0, 86400],
  ['countdown', 0, 600],
] as const) {
  numberOption(name, values[name], min, max);
}
if (values.seed !== undefined) numberOption('seed', values.seed, 0, 2 ** 31);
if (values.year !== undefined) numberOption('year', values.year, 1900, 2100);

const seed = values.seed !== undefined ? Number(values.seed) : Math.floor(Math.random() * 1e6);
const host = await startHost({
  port: Number(values.port),
  webRoot,
  ...(values.room ? { room: values.room } : {}),
  seed,
  nations: Number(values.nations),
  ...(values.year ? { startYear: Number(values.year) } : {}),
  ...(values.load ? { loadText: await readSave(resolve(cwd, values.load)) } : {}),
  savesDir: resolve(cwd, values.saves ?? 'saves'),
  graceMs: Number(values.grace) * 1000,
  countdownMs: Number(values.countdown) * 1000,
  log: (line) => console.log(`[host] ${line}`),
});

const code = host.room.code;
const urls = lanAddresses().map((ip) => `http://${ip}:${host.port}/?join=${code}`);
console.log(`\nNationBox host running. Room ${code}${values.load ? '' : `, seed ${seed}`}.\n`);
console.log(`  On this computer:  http://localhost:${host.port}/?join=${code}`);
for (const url of urls) console.log(`  On your network:   ${url}`);
if (urls[0]) qrcode.generate(urls[0], { small: true }, (qr) => console.log(`\n${qr}`));
console.log(
  `\nOthers must be on the same network (not a guest Wi-Fi that isolates devices).` +
    `\nIf they cannot connect, allow the port: sudo ufw allow ${host.port}/tcp\nCtrl+C stops the host.\n`,
);

const stop = (): void => {
  console.log('\nStopping the host.');
  host.close().then(
    () => process.exit(0),
    () => process.exit(1),
  );
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
