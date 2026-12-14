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

// Player actions: change the tax rate and see political capital drop; walk every panel.
const stat = (i) => page.locator('[data-testid=stats] .stat').nth(i).innerText();
const pc0 = await stat(1);
await page.click('[data-testid=open-budget]');
await page.waitForSelector('[data-testid=panel]');
await page.screenshot({ path: `${out}/panel-budget.png` });
await page.locator('[data-testid=tax-slider]').fill('0.25');
await page.click('[data-testid=apply-tax]');
await page.waitForSelector('[data-testid=feedback]');
const feedback = await page.locator('[data-testid=feedback]').innerText();
if (!feedback.startsWith('Done')) throw new Error('tax change was not applied: ' + feedback);
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
const pc1 = await stat(1);
console.log('political capital', pc0, '->', pc1);
if (pc0 === pc1) throw new Error('political capital did not change after an action');

for (const id of [
  'cabinet',
  'parliament',
  'laws',
  'treaties',
  'intelligence',
  'research',
  'diplomacy',
  'military',
  'titles',
]) {
  await page.click(`[data-testid=open-${id}]`);
  await page.waitForSelector('[data-testid=panel]');
  await page.screenshot({ path: `${out}/panel-${id}.png` });
  if (id === 'treaties') {
    const go = page.locator('button[data-testid^=propose-treaty-]:not([disabled])').first();
    if ((await go.count()) > 0) {
      await go.click();
      await page.waitForSelector('[data-testid=feedback]');
      console.log('treaty proposal:', await page.locator('[data-testid=feedback]').innerText());
      await page.screenshot({ path: `${out}/panel-treaties-after.png` });
    } else console.log('no treaty proposal available to click');
  }
  if (id === 'intelligence') {
    await page.selectOption('[data-testid=intel-share]', { index: 3 });
    await page.click('[data-testid=intel-apply]');
    await page.waitForSelector('[data-testid=feedback]');
    const f1 = await page.locator('[data-testid=feedback]').innerText();
    if (!f1.startsWith('Done')) throw new Error('intel funding was not applied: ' + f1);
    const go = page.locator('button[data-testid^=op-gatherIntel-]:not([disabled])').first();
    if ((await go.count()) > 0) {
      await go.click();
      await page.locator('[data-testid=feedback]', { hasText: /^Done/ }).waitFor();
      console.log('intel operation:', await page.locator('[data-testid=feedback]').innerText());
      await page.waitForSelector('[data-testid=intel-log] li');
    } else console.log('no intelligence operation available to click');
    await page.screenshot({ path: `${out}/panel-intelligence-after.png` });
  }
  if (id === 'parliament') await page.waitForSelector('[data-testid=seatbar]');
  if (id === 'laws') {
    const go = page.locator('button.primary[data-testid^=propose-]:not([disabled])').first();
    if ((await go.count()) > 0) {
      await go.click();
      await page.waitForSelector('[data-testid=feedback]');
      const text = await page.locator('[data-testid=feedback]').innerText();
      console.log('law proposal:', text);
      if (!text.startsWith('Done')) throw new Error('law proposal was not applied: ' + text);
      await page.screenshot({ path: `${out}/panel-laws-after.png` });
    } else console.log('no passing law reform available to click');
  }
  if (id === 'research') {
    await page.locator('[data-testid=priority-science]').fill('0.9');
    await page.click('[data-testid=apply-research]');
    await page.waitForSelector('[data-testid=feedback]');
  }
  if (id === 'titles') {
    await page.selectOption('[data-testid=preset]', { index: 1 });
    await page.click('[data-testid=apply-title]');
    await page.waitForSelector('[data-testid=feedback]');
    const t = await page.locator('[data-testid=feedback]').innerText();
    if (!t.startsWith('Done')) throw new Error('title change failed: ' + t);
  }
  await page.keyboard.press('Escape');
}

const date0 = await page.locator('[data-testid=date]').innerText();
// Run fast; a war starting auto-pauses the clock, so dismiss the notice and carry on.
let sawNotice = false;
async function decideEvents() {
  for (let n = 0; n < 6 && (await page.locator('[data-testid=panel]').isVisible()); n++) {
    // A major event opened the Events panel: decide it (the first affordable option).
    const choose = page.locator('button[data-testid^=choose-]:not([disabled])').first();
    if ((await choose.count()) > 0) {
      await page.screenshot({ path: `${out}/panel-events.png` });
      await choose.click();
      await page.waitForSelector('[data-testid=feedback]');
      const text = await page.locator('[data-testid=feedback]').innerText();
      console.log('event decision:', text);
      if (!text.startsWith('Done')) throw new Error('event decision was not applied: ' + text);
    }
    await page.getByRole('button', { name: 'Close' }).click();
    await page.waitForTimeout(200);
  }
}

for (let i = 0; i < 10; i++) {
  for (let tries = 0; tries < 6; tries++) {
    await decideEvents();
    try {
      await page.click('[data-testid=speed-4]', { timeout: 2000 });
      break;
    } catch {
      // A new event opened the panel meanwhile: decide it and try again.
    }
  }
  await page.waitForTimeout(1500);
  await decideEvents();
  const notice = page.locator('[data-testid=notice]');
  if (await notice.isVisible()) {
    sawNotice = true;
    await page.screenshot({ path: `${out}/autopause.png` });
    for (let tries = 0; tries < 6; tries++) {
      await decideEvents();
      try {
        await notice.getByText('OK').click({ timeout: 2000 });
        break;
      } catch {
        // Another event opened the panel: decide it and try again.
      }
    }
  }
}
const date1 = await page.locator('[data-testid=date]').innerText();
await page.click('[data-testid=speed-0]');
console.log('auto-pause seen:', sawNotice);
console.log('date', date0, '->', date1);
if (date0 === date1) throw new Error('clock did not advance');

for (const mode of ['political', 'terrain', 'resources', 'culture', 'unrest', 'war', 'intel']) {
  await page.selectOption('[data-testid=mode-select]', mode);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/mode-${mode}.png` });
}
await page.selectOption('[data-testid=mode-select]', 'intel');
for (const [x, y] of [
  [250, 250],
  [500, 300],
  [700, 400],
  [400, 500],
  [800, 250],
]) {
  await page.mouse.click(x, y);
  await page.getByText('Nation', { exact: true }).click();
  if ((await page.locator('[data-testid=fogged]').count()) > 0) break;
}
await page.screenshot({ path: `${out}/nation-fogged.png` });
console.log('fogged nation panel seen:', (await page.locator('[data-testid=fogged]').count()) > 0);
await page.selectOption('[data-testid=mode-select]', 'political');
await page.getByText('News', { exact: true }).click();
await page.waitForSelector('[data-testid=news] .story');
await page.screenshot({ path: `${out}/news-world.png` });
await page.click('[data-testid=news-domestic]');
await page.waitForSelector('[data-testid=news] .story');
await page.screenshot({ path: `${out}/news-domestic.png` });
console.log('domestic stories:', await page.locator('[data-testid=news] .story').count());
await page.getByText(/^Inbox/).click();
await page.screenshot({ path: `${out}/inbox.png` });
await page.click('[data-testid=open-military]');
await page.screenshot({ path: `${out}/panel-military-late.png` });
await page.keyboard.press('Escape');
await page.hover('[data-testid=stats] .tip >> nth=0');
await page.screenshot({ path: `${out}/tooltip.png` });
await page.getByText('Nation', { exact: true }).click();
await page.screenshot({ path: `${out}/nation-panel.png` });
await page.getByText('AI', { exact: true }).click();
await page.screenshot({ path: `${out}/decisions.png` });

// Save, run on, load back, then reload the page and continue from the autosave.
const dateA = await page.locator('[data-testid=date]').innerText();
await page.click('[data-testid=open-saves]');
await page.waitForSelector('[data-testid=save-manager]');
await page.click('[data-testid=save-new]');
await page.locator('[data-testid^=save-manual-]').first().waitFor();
await page.screenshot({ path: `${out}/panel-saves.png` });
await page.keyboard.press('Escape');
await page.click('[data-testid=speed-3]');
await page.waitForTimeout(1500);
await page.click('[data-testid=speed-0]');
const dateB = await page.locator('[data-testid=date]').innerText();
if (dateB === dateA) throw new Error('clock did not advance before loading');
await page.click('[data-testid=open-saves]');
await page.locator('button[data-testid^=load-manual-]').first().click();
await page.locator('[data-testid=date]', { hasText: dateA }).waitFor({ timeout: 20000 });
console.log('loaded back to', dateA, 'from', dateB);
await page.reload();
await page.waitForSelector('[data-testid=newgame]');
await page.click('[data-testid=saved-games] summary');
await page.locator('[data-testid=load-autosave]').waitFor();
await page.screenshot({ path: `${out}/newgame-saves.png` });
await page.click('[data-testid=load-autosave]');
await page.waitForSelector('[data-testid=side]');
console.log('continued from the autosave after a reload');

await browser.close();
if (errors.length) {
  console.log('console errors:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('ok, screenshots in', out);
