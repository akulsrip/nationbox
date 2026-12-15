// One-command launcher: pnpm play
// Pulls the latest main, installs only when the lockfile changed, asks how to
// play and starts it. No packaging. Flags: --no-update, --single, --host.
import { execSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';

const args = new Set(process.argv.slice(2));
const run = (cmd) => execSync(cmd, { stdio: 'inherit' });
const out = (cmd) => execSync(cmd, { encoding: 'utf8' }).trim();

function update() {
  try {
    if (out('git status --porcelain --untracked-files=no')) {
      console.log('Local changes found, skipping the update.');
      return;
    }
    const before = out('git rev-parse HEAD');
    const lockBefore = out('git rev-parse HEAD:pnpm-lock.yaml');
    run('git pull --ff-only');
    const after = out('git rev-parse HEAD');
    if (before === after) console.log('Already up to date.');
    else console.log(`Updated ${before.slice(0, 7)} -> ${after.slice(0, 7)}.`);
    if (lockBefore !== out('git rev-parse HEAD:pnpm-lock.yaml')) {
      console.log('Dependencies changed, installing...');
      run('pnpm install');
    }
  } catch {
    console.log('Could not update (offline?), starting the version you have.');
  }
}

function openBrowser(url) {
  const cmd =
    process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start ""' : 'xdg-open';
  try {
    execSync(`${cmd} ${url}`, { stdio: 'ignore' });
  } catch {
    console.log(`Open ${url} in your browser.`);
  }
}

if (!args.has('--no-update')) update();

let mode = args.has('--host') ? 'm' : args.has('--single') ? 's' : '';
if (!mode) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question('Single-player (s) or host multiplayer (m)? [s] ');
  rl.close();
  mode = answer.trim().toLowerCase().startsWith('m') ? 'm' : 's';
}

if (mode === 'm') {
  console.log('Building and starting the host (port 5174)...');
  setTimeout(() => openBrowser('http://localhost:5174'), 8000);
  spawn('pnpm', ['host'], { stdio: 'inherit' });
} else {
  console.log('Starting the game (port 5173)...');
  setTimeout(() => openBrowser('http://localhost:5173'), 4000);
  spawn('pnpm', ['web'], { stdio: 'inherit' });
}
