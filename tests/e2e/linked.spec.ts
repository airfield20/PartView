/**
 * M13, files by URL, as deployed: Portable Parts is one HTML file on a static file server, next to the
 * part's STEP file and prints. A tiny local web server stands in for that server here.
 */
import { createServer, type Server } from 'node:http';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.pdf': 'application/pdf', '.step': 'application/octet-stream' };

let site = '';
let server: Server;
let base = '';

test.beforeAll(async () => {
  site = mkdtempSync(join(tmpdir(), 'portableparts-site-'));
  mkdirSync(join(site, 'prints'));
  copyFileSync(join(root, 'dist-single/cad-share-viewer.html'), join(site, 'PortableParts.ppart.html'));
  server = createServer((req, res) => {
    const path = join(site, decodeURIComponent(new URL(req.url!, 'http://x').pathname));
    try {
      const body = readFileSync(path);
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'content-length': body.length });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const a = server.address();
  base = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}/`;
});
test.afterAll(async () => {
  await new Promise((ok) => server.close(ok));
  rmSync(site, { recursive: true, force: true });
});
test.beforeEach(() => {
  copyFileSync(join(root, 'test-files/flange_mm_AP242.step'), join(site, 'flange.step'));
  copyFileSync(join(root, 'test-files/prints/flange_drawing.pdf'), join(site, 'prints/flange.pdf'));
});

const ready = (page: Page) => page.locator('html[data-ready="true"]').waitFor({ timeout: 20_000 });
const modelShown = (page: Page) => expect.poll(() => page.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 40_000 }).toBe('model');
const state = (page: Page) => page.evaluate(() => (globalThis as any).__csvStore.getState());

async function addByUrl(page: Page, link: string) {
  await page.getByTestId('files-open').click();
  await page.getByTestId('add-url-input').fill(link);
  if (link.endsWith('.pdf')) await page.screenshot({ path: test.info().outputPath('files-panel.png') });
  await page.getByTestId('add-url-button').click();
  await expect(page.getByTestId('files-msg')).toContainText(`Added from ${link}`, { timeout: 40_000 });
  await page.getByTestId('files-close').click();
}

/** The author's side: add both files by URL, add callouts, export the website copy next to them. */
async function makeSite(page: Page) {
  await page.goto(`${base}PortableParts.ppart.html`);
  await ready(page);
  // No link typed: nothing can be added.
  await page.getByTestId('files-open').click();
  await expect(page.getByTestId('add-url-button')).toBeDisabled();
  await page.getByTestId('files-close').click();
  await addByUrl(page, 'flange.step');
  await modelShown(page);
  await addByUrl(page, 'prints/flange.pdf');
  await expect(page.getByTestId('tab-flange.pdf')).toBeVisible();
  const files = (await state(page)).manifest.files;
  expect(files.map((f: any) => [f.name, f.url])).toEqual([
    ['flange.step', 'flange.step'],
    ['flange.pdf', 'prints/flange.pdf'],
  ]);
  // One callout on the model, one pinned to the print.
  const print = files[1].id;
  await page.evaluate((print) => {
    const view = { cam: [100, -100, 80], target: [0, 0, 0], ortho: true };
    const c = (id: string, n: number, over: object) => ({ id, n, kind: 'note', refs: [], anchor: [0, 0, 12], note: `note ${n}`, severity: 'info', view, by: 'author', ...over });
    (globalThis as any).__csvStore.dispatch({ type: 'manifest/extras', views: [], callouts: [c('a', 1, {}), c('b', 2, { on3d: false, pin: { file: print, page: 1, xy: [0.5, 0.5] } })], notepad: '', replies: [] });
  }, print);
  // Share: links by default, explained; packing makes it big.
  await page.getByTestId('share-open').click();
  await expect(page.getByTestId('share-summary')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('pack-linked')).not.toBeChecked();
  await expect(page.getByTestId('pack-explain')).toContainText('next to this Portable Parts page');
  await page.screenshot({ path: test.info().outputPath('share-pack.png') });
  const small = (await page.getByTestId('share-link').inputValue()).length;
  expect(small).toBeLessThan(3000);
  await page.getByTestId('pack-linked').check();
  await expect(page.getByTestId('pack-explain')).toContainText('works anywhere');
  await expect.poll(async () => (await page.getByTestId('share-link').inputValue()).length, { timeout: 30_000 }).toBeGreaterThan(small * 5);
  await page.getByTestId('pack-linked').uncheck();
  await expect.poll(async () => (await page.getByTestId('share-link').inputValue()).length, { timeout: 30_000 }).toBe(small);
  // The website copy: an HTML file that points at the files.
  const dl = page.waitForEvent('download');
  await page.getByTestId('share-html').click();
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/\.ppart\.html$/);
  await d.saveAs(join(site, 'flange.ppart.html'));
  await expect(page.getByTestId('share-copied')).toContainText('same folder as the files');
  await page.getByTestId('share-close').click();
}

test.describe('single-file build · files by URL (M13)', () => {
  test('author adds files by URL; the website copy loads them; a changed file hides its callouts; Use new file marks them Outdated', async ({ page }) => {
    test.setTimeout(150_000);
    await makeSite(page);
    // The machinist opens the website copy: both files load from beside it, callouts shown.
    const m = await page.context().newPage();
    await m.goto(`${base}flange.ppart.html`);
    await ready(m);
    await modelShown(m);
    await expect(m.getByTestId('callout-card-1')).toBeVisible();
    await expect(m.getByTestId('changed-banner')).toHaveCount(0);
    // The part is updated on the server (still the same model, but different bytes).
    appendFileSync(join(site, 'flange.step'), '\n');
    await m.reload();
    await ready(m);
    await modelShown(m);
    await expect(m.getByTestId('changed-banner')).toContainText("Callouts on flange.step aren't shown because the file has changed since this file was made");
    await expect(m.getByTestId('callout-card-1')).toHaveCount(0); // on the model: hidden
    await expect(m.getByTestId('callout-card-2')).toBeVisible(); // on the print, which didn't change
    await expect(m.getByTestId('changed-usenew')).toHaveCount(0); // the machinist can't take it
    // The author takes the new file: the callout comes back, Outdated, until marked correct.
    await m.getByTestId('author-mode').click();
    await m.getByTestId('changed-usenew').click();
    await expect(m.getByTestId('changed-banner')).toHaveCount(0);
    await expect(m.getByTestId('callout-outdated-1')).toBeVisible();
    await m.screenshot({ path: test.info().outputPath('outdated.png') });
    await m.getByTestId('callout-ok-1').click();
    await expect(m.getByTestId('callout-outdated-1')).toHaveCount(0);
    // A print that's gone: it just says so.
    rmSync(join(site, 'prints/flange.pdf'));
    await m.reload();
    await ready(m);
    await modelShown(m);
    await expect(m.getByText('Couldn\'t load "flange.pdf" from prints/flange.pdf: not found (HTTP 404).')).toBeVisible();
    await expect(m.getByTestId('tab-flange.pdf')).toHaveCount(0);
  });

  test('a changed print hides the callouts pinned on it', async ({ page }) => {
    test.setTimeout(120_000);
    await makeSite(page);
    appendFileSync(join(site, 'prints/flange.pdf'), '\n%changed\n');
    const m = await page.context().newPage();
    await m.goto(`${base}flange.ppart.html`);
    await ready(m);
    await modelShown(m);
    await expect(m.getByTestId('changed-banner')).toContainText('Callouts on flange.pdf');
    await expect(m.getByTestId('callout-card-1')).toBeVisible();
    await expect(m.getByTestId('callout-card-2')).toHaveCount(0);
  });

  test('Download: the original files, the 3D view and a drawing as PNG and PDF, in Machinist View', async ({ page }) => {
    test.setTimeout(150_000);
    await makeSite(page);
    // A drawing made from the model, so there's a drawing to save too.
    await page.getByTestId('make-drawing-open').click();
    await page.getByTestId('md-make').click();
    await expect(page.locator('.drawing-sheet .dv-host canvas').first()).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('tab-model').click();
    await page.evaluate(() => (globalThis as any).__csvStore.dispatch({ type: 'mode/set', mode: 'view' }));
    await page.getByTestId('files-open').click();
    const save = async (id: string) => {
      const dl = page.waitForEvent('download');
      await page.getByTestId(id).click();
      const d = await dl;
      const p = join(site, `dl-${d.suggestedFilename()}`);
      await d.saveAs(p);
      return { name: d.suggestedFilename(), bytes: readFileSync(p) };
    };
    const step = await save('file-download-flange.step');
    expect(step.name).toBe('flange.step');
    expect(step.bytes.equals(readFileSync(join(site, 'flange.step')))).toBe(true);
    const pdf = await save('file-download-flange.pdf');
    expect(pdf.bytes.equals(readFileSync(join(site, 'prints/flange.pdf')))).toBe(true);
    const png3d = await save('file-png-flange.step');
    expect(png3d.name).toMatch(/3D view\.png$/);
    expect(png3d.bytes.subarray(0, 4).toString('latin1')).toBe('\x89PNG');
    const drawing = (await state(page)).manifest.files.find((f: any) => f.type === 'drawing');
    if (!(await page.getByTestId('files-panel').isVisible())) await page.getByTestId('files-open').click();
    const dpdf = await save(`file-pdf-${drawing.name}`);
    expect(dpdf.name).toMatch(/drawing\.pdf$/);
    expect(dpdf.bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(dpdf.bytes.length).toBeGreaterThan(5000);
    writeFileSync(test.info().outputPath('drawing.pdf'), dpdf.bytes);
    writeFileSync(test.info().outputPath('3d.png'), png3d.bytes);
  });
});

test('test parts load by URL from test-parts/ beside the app, and the app carries no STEP data', async ({ page }) => {
  const html = readFileSync(join(root, 'site/PortableParts.ppart.html'), 'latin1');
  // Only the menu list is inside the app: a small JSON block, no file data.
  const block = /<script type="application\/json" id="sample-parts">([\s\S]*?)<\/script>/.exec(html);
  expect(block).not.toBeNull();
  expect(block![1].length).toBeLessThan(10_000);
  expect(JSON.parse(block![1]).length).toBeGreaterThan(10);
  await page.goto('http://127.0.0.1:4174/PortableParts.ppart.html');
  await ready(page);
  await page.getByTestId('test-parts-toggle').click();
  await page.getByTestId('sample-flange-with-prints').click();
  await modelShown(page);
  await expect.poll(async () => (await state(page)).manifest.files.length, { timeout: 30_000 }).toBe(5);
  const files = (await state(page)).manifest.files;
  expect(files.map((f: any) => f.url)).toEqual([
    'test-parts/flange_mm_AP242.step',
    'test-parts/prints/flange_drawing.pdf',
    'test-parts/prints/flange_drawing.dxf',
    'test-parts/prints/flange_print.jpg',
    'test-parts/prints/Flange%20drawing.drawing.json',
  ]);
  expect(files[4].name).toBe('Flange drawing.drawing.json');
});
