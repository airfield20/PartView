/**
 * The live flange on the home page (site-src/index.html, #demo): a share link made the way an author
 * would, with the real app. The flange STEP and its PDF print are added by URL (test-parts/, next to
 * PartView on the site), then two callouts are measured on the model and pinned on the print:
 *   1. the bore (Smart pick), which the print doesn't dimension;
 *   2. the bolt hole pattern.
 * The link opens with the model and the print side by side. The home page also shows the embed
 * code exactly as Share → Embed in a web page copies it (pointed at the live site). Its fragment goes into the home page's iframe, in the embed view (?embed, M12). Run after `npm run build:single`:
 *   PW_CHROME_PATH=/usr/bin/google-chrome node tools/make-home-embed.mjs
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const PORT = 4176;
/** Where the home page lives: the embed code it shows points here. */
const SITE = 'https://airfield20.github.io/PartView/';
const server = spawn('node', ['scripts/serve-static.mjs', 'site', String(PORT)], { stdio: 'ignore' });
await wait(500);
const browser = await chromium.launch({ executablePath: process.env.PW_CHROME_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/PartView.PartView.html`);
  await page.locator('html[data-ready="true"]').waitFor();

  for (const link of ['test-parts/flange_mm_AP242.step', 'test-parts/prints/flange_drawing.pdf']) {
    await page.getByTestId('files-open').click();
    await page.getByTestId('add-url-input').fill(link);
    await page.getByTestId('add-url-button').click();
    await page.getByTestId('files-msg').filter({ hasText: `Added from ${link}` }).waitFor({ timeout: 60_000 });
    await page.getByTestId('files-close').click();
  }
  await page.waitForFunction(() => globalThis.__csvViewer?.stats().kind === 'model', null, { timeout: 60_000 });
  await page.getByTestId('tab-model').click();
  await page.evaluate(() => globalThis.__csvViewer.setView('iso'));
  await wait(800);

  /** Tap a cylindrical face of this radius whose axis passes near (ax, ay): the bore (r 20 at 0,0), the hole at +X (r 4 at 37.5,0). */
  const tapFace = async (want) => {
    const at = await page.evaluate((want) => {
      const v = globalThis.__csvViewer;
      const faces = v.currentModel().brep.faces;
      const r = v.renderer.domElement.getBoundingClientRect();
      for (let y = r.top + 130; y < r.bottom - 90; y += 3)
        for (let x = r.left + 320; x < r.right - 130; x += 3) {
          if (document.elementFromPoint(x, y) !== v.renderer.domElement) continue;
          const p = v.pick(x, y, 'mouse');
          const s = p && p.kind === 'face' ? faces[p.id].surface : null;
          if (s && s.type === 'cylinder' && Math.abs(s.radius - want.r) < 0.01 && Math.hypot(s.axisPoint[0] - want.ax, s.axisPoint[1] - want.ay) < 0.5) return { x, y };
        }
      return null;
    }, want);
    if (!at) throw new Error(`face ${JSON.stringify(want)} not found on screen`);
    await page.mouse.click(at.x, at.y);
  };
  const ensurePanel = async () => {
    if ((await page.getByTestId('callouts-panel-toggle').getAttribute('aria-pressed')) !== 'true') await page.getByTestId('callouts-panel-toggle').click();
  };
  const tapPrint = async (fx, fy) => {
    const b = await page.getByTestId('print-sheet').boundingBox();
    await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy);
  };

  // 1. The bore, a Smart pick, with a note.
  await ensurePanel();
  await page.getByTestId('tool-smart').click();
  await tapFace({ r: 20, ax: 0, ay: 0 });
  console.log('callout 1:', await page.getByTestId('result-value').textContent());
  await page.getByTestId('add-callout').click();
  await page.getByTestId('callout-note').fill('Not dimensioned on the print');
  await page.getByTestId('callout-done').click();

  // 2. The bolt hole pattern, from the hole at +X.
  await page.getByTestId('tool-pattern').click();
  await tapFace({ r: 4, ax: 37.5, ay: 0 });
  console.log('callout 2:', await page.getByTestId('result-value').textContent());
  await page.getByTestId('add-callout').click();
  await page.getByTestId('callout-done').click();

  // Pin both on page 1 of the PDF: the bore in the middle of the top view, the hole on its right.
  for (const [n, fx, fy] of [[1, 0.335, 0.43], [2, 0.46, 0.44]]) {
    await ensurePanel();
    await page.getByTestId(`callout-edit-${n}`).click();
    await page.getByTestId('callout-pin').click();
    await page.locator('[data-testid=pdf-page][data-rendered]').first().waitFor({ timeout: 30_000 });
    await wait(500);
    await tapPrint(fx, fy);
    await page.getByTestId(`pin-${n}`).waitFor();
  }
  // Balloons apart (owner, 2026-12-13): callout 1 above its feature, callout 2 below, in 3D and on the print.
  await page.evaluate(() => {
    const s = globalThis.__csvStore;
    const by = (n) => s.getState().manifest.callouts.find((c) => c.n === n);
    const place = (n, balloon, off) => s.dispatch({ type: 'callout/update', id: by(n).id, patch: { balloon, pin: { ...by(n).pin, off } } });
    place(1, [-10, -80], [0, -0.17]);
    place(2, [10, 60], [0, 0.17]);
  });
  // Opens side by side: the model and the print with its pins; a tap on a pin turns the model to it.
  await page.getByTestId('default-view').selectOption({ label: '3D model + flange_drawing.pdf, side by side' });
  await wait(800);
  await page.screenshot({ path: process.env.SHOT ?? 'embed-check.png' });

  await page.getByTestId('share-open').click();
  await page.getByTestId('share-summary').waitFor({ timeout: 60_000 });
  const link = await page.getByTestId('share-link').inputValue();
  const hash = new URL(link).hash;
  console.log(`link: ${link.length} characters`);
  // The embed code exactly as the Share panel copies it, pointed at the live site instead of this local server.
  await page.getByTestId('share-web').click();
  await page.getByTestId('share-copied').filter({ hasText: 'Embed code copied' }).waitFor();
  const code = (await page.evaluate(() => navigator.clipboard.readText())).replace(`http://127.0.0.1:${PORT}/`, SITE);

  const file = 'site-src/index.html';
  const html = readFileSync(file, 'utf8');
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const next = html
    .replace(/(data-src="PartView\.PartView\.html\?embed)#[^"]*"/, `$1${hash}"`)
    .replace(/(<code id="embed-code">)[\s\S]*?(<\/code>)/, (_, a, b) => `${a}${esc(code)}${b}`);
  if (next === html && !html.includes(hash)) throw new Error('no data-src="PartView.PartView.html?embed#…" in the home page');
  writeFileSync(file, next);
  console.log(`wrote the link into ${file}`);
} finally {
  await browser.close();
  server.kill();
}
