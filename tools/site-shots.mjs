/**
 * Screenshots of Portable Parts for the home page (site-src/assets/). Run after `npm run build`:
 *   node tools/site-shots.mjs
 */
import { chromium, devices } from '@playwright/test';
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

const PORT = 4175;
const server = spawn('node', ['scripts/serve-static.mjs', 'site', String(PORT)], { stdio: 'ignore' });
await wait(500);
const APP = `http://127.0.0.1:${PORT}/PortableParts.ppart.html`;
const browser = await chromium.launch({ executablePath: process.env.PW_CHROME_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function open(ctx, sample) {
  const page = await ctx.newPage();
  await page.goto(APP);
  await page.locator('html[data-ready="true"]').waitFor();
  await page.getByTestId('test-parts-toggle').click();
  await page.getByTestId(`sample-${sample}`).click();
  await page.waitForFunction(() => globalThis.__csvViewer?.stats().kind === 'model', null, { timeout: 60_000 });
  await wait(800);
  return page;
}
const screen = (page, p) =>
  page.evaluate((p) => {
    const v = globalThis.__csvViewer;
    const q = v.active.position.clone().set(p[0], p[1], p[2]).project(v.active);
    const r = v.container.getBoundingClientRect();
    return { x: r.left + ((q.x + 1) / 2) * r.width, y: r.top + ((1 - q.y) / 2) * r.height };
  }, p);
const callouts = (page, list) =>
  page.evaluate((list) => {
    const s = globalThis.__csvStore;
    const view = { cam: [140, -160, 120], target: [0, 0, 6], ortho: true };
    s.dispatch({
      type: 'manifest/extras',
      views: [],
      notepad: '',
      replies: [],
      callouts: list.map((c, i) => ({ id: `c${i}`, n: i + 1, kind: 'note', refs: [], anchor: c.at, note: c.note ?? '', name: c.name, severity: 'info', view, by: 'author', balloon: c.off, ...(c.pin ? { pin: c.pin } : {}) })),
    });
  }, list);

// 1. The author's view: the NIST FTC 10 housing (test-files/showcase/SOURCES.md) with named callouts,
//    its NIST drawing beside it on the page that shows the ribbed side, each callout pinned there too.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1.5 });
  const page = await open(ctx, 'nist-housing');
  await page.waitForFunction(() => globalThis.__csvStore.getState().manifest.files.length === 2, null, { timeout: 60_000 });
  const pdf = (await page.evaluate(() => globalThis.__csvStore.getState().manifest.files)).find((f) => f.type === 'pdf').id;
  const pin = (xy, off) => ({ file: pdf, page: 2, xy, off });
  await callouts(page, [
    { at: [-30, -37.5, 28], name: '4× Ø10 ±0.25, 10 deep', off: [-70, 70], pin: pin([0.311, 0.399], [-0.05, -0.06]) },
    { at: [75, -28.5, 8], name: '4× c\'bore Ø10 ±0.25, 2 deep', off: [40, 70], pin: pin([0.691, 0.503], [0.04, 0.06]) },
    { at: [62.5, 25, 17.75], name: 'Ø5.5 ±0.2 cross-drill, 35 deep', off: [60, -80], pin: pin([0.666, 0.469], [0.06, -0.05]) },
  ]);
  await page.evaluate((pdf) => {
    const s = globalThis.__csvStore;
    s.dispatch({ type: 'workspace/split', split: true });
    s.dispatch({ type: 'workspace/tab', tab: pdf });
    s.dispatch({ type: 'workspace/page', file: pdf, page: 2 });
    globalThis.__csvViewer.setView('iso');
  }, pdf);
  await wait(3000);
  await page.screenshot({ path: 'site-src/assets/author-view.jpg', type: 'jpeg', quality: 86 });
  await ctx.close();
}

// 2. A section through the NIST housing's cross-drilled holes.
{
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1.5 });
  const page = await open(ctx, 'nist-housing');
  await page.evaluate(() => globalThis.__csvViewer.setView('iso'));
  await page.getByTestId('section-toggle').click();
  await page.getByTestId('section-x').click();
  // Through the boss and the pads at x = 43 (the readout counts from the part's -X end, x = -79.7): the ribs, the side holes and the pocket stay in view.
  await page.getByTestId('section-value').fill('122.7');
  await page.getByTestId('section-value').press('Enter');
  await page.getByTestId('section-toggle').click();
  await wait(1200);
  await page.screenshot({ path: 'site-src/assets/section.jpg', type: 'jpeg', quality: 86 });
  await ctx.close();
}

// 3. On a phone: from a radius's sharp corner to the far corner, with X, Y, Z legs.
{
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await open(ctx, 'rounded_plate_mm.step');
  const r = await screen(page, [25 + 5 * Math.SQRT1_2, -15 - 5 * Math.SQRT1_2, 5]);
  await page.touchscreen.tap(r.x, r.y);
  await wait(500);
  await page.getByTestId('tool-points').click();
  const kept = await page.evaluate(() => globalThis.__csvViewer['kept'][0].p);
  const a = await screen(page, kept);
  await page.touchscreen.tap(a.x, a.y);
  const b = await screen(page, [-30, 15, 10]);
  await page.touchscreen.tap(b.x, b.y);
  await wait(900);
  await page.screenshot({ path: 'site-src/assets/phone-legs.jpg', type: 'jpeg', quality: 86 });
  await ctx.close();
}

// 4. A drawing made from the model (the reBot arm link).
{
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 820 }, deviceScaleFactor: 1.5 });
  const page = await open(ctx, 'rebot_rotator_link.step');
  await page.getByTestId('make-drawing-open').click();
  await page.getByTestId('md-make').click();
  await page.locator('.drawing-sheet .dv-host canvas').first().waitFor({ timeout: 30_000 });
  await wait(2500);
  await page.screenshot({ path: 'site-src/assets/drawing.jpg', type: 'jpeg', quality: 86 });
  await ctx.close();
}

await browser.close();
server.kill();
console.log('site-shots: wrote site-src/assets/*.jpg');
