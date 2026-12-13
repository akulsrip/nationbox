// Smoke test and screenshots for the web layer. Needs `vite preview` or `vite` running.
// Usage: node web/e2e/screenshots.mjs [url] [outDir]   (Playwright and Chromium must be installed)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.argv[2] ?? 'http://localhost:4173/';
const out = process.argv[3] ?? '/tmp/nationbox-shots';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({
  viewport: { width: 1400, height: 860 },
  deviceScaleFactor: 1,
});
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(url);
await page.waitForSelector('[data-testid=map] canvas', { timeout: 30000 });
await page.waitForSelector('[data-testid=date]', { timeout: 30000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/01-newgame.png` });

// Click the middle of the map to pick a nation, then start.
const box = await page.locator('[data-testid=map] canvas').boundingBox();
let picked = false;
for (const [fx, fy] of [
  [0.5, 0.5],
  [0.4, 0.4],
  [0.6, 0.55],
  [0.3, 0.5],
  [0.7, 0.5],
  [0.5, 0.3],
]) {
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  if (await page.locator('[data-testid=start]').isVisible()) {
    picked = true;
    break;
  }
}
if (!picked) throw new Error('could not pick a nation');
await page.screenshot({ path: `${out}/02-picked.png` });
await page.click('[data-testid=start]');
await page.waitForSelector('[data-testid=stats]');

const date0 = await page.locator('[data-testid=date]').innerText();
// Run fast; a war starting auto-pauses the clock, so dismiss the notice and carry on.
let sawNotice = false;
for (let i = 0; i < 6; i++) {
  await page.click('[data-testid=speed-4]');
  await page.waitForTimeout(1500);
  const notice = page.locator('[data-testid=notice]');
  if (await notice.isVisible()) {
    sawNotice = true;
    await page.screenshot({ path: `${out}/autopause.png` });
    await notice.getByText('OK').click();
  }
}
const date1 = await page.locator('[data-testid=date]').innerText();
await page.click('[data-testid=speed-0]');
console.log('auto-pause seen:', sawNotice);
console.log('date', date0, '->', date1);
if (date0 === date1) throw new Error('clock did not advance');

for (const mode of ['political', 'terrain', 'resources', 'culture', 'unrest', 'war']) {
  await page.click(`[data-testid=mode-${mode}]`);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/mode-${mode}.png` });
}
await page.click('[data-testid=mode-political]');
await page.hover('[data-testid=stats] .tip >> nth=0');
await page.screenshot({ path: `${out}/tooltip.png` });
await page.getByText('Nation', { exact: true }).click();
await page.screenshot({ path: `${out}/nation-panel.png` });
await page.getByText('AI decisions').click();
await page.screenshot({ path: `${out}/decisions.png` });

await browser.close();
if (errors.length) {
  console.log('console errors:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('ok, screenshots in', out);
