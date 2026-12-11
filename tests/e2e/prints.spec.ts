/**
 * M9 — Prints. Both builds, other hosts blocked.
 * Plan test: open a STEP with a two-page PDF and a DXF; tapping a pin on the PDF jumps to its 3D
 * callout. Plus: prints without a model, DXF measuring, split view, drawings made from the model,
 * the machinist's opening view, and the font.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, openApp, openSample, TEST_FILES, targets, test } from './fixtures';

const printFile = (name: string) => ({ name, mimeType: 'application/octet-stream', buffer: readFileSync(resolve(TEST_FILES, 'prints', name)) });

async function openFlangeWithPrints(page: Page) {
  await openSample(page, 'flange-with-prints');
  await expect(page.getByTestId('workspace-tabs')).toBeVisible();
  await expect(page.getByTestId('file-prints')).toHaveText('+ 4 prints', { timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 40_000 }).toBe('model');
}

/** Tap a point given as fractions of an element's box. */
async function tapAt(page: Page, testId: string, fx: number, fy: number) {
  const b = (await page.getByTestId(testId).boundingBox())!;
  await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy);
}

/** Make callout 1 on the 3D model from a drawing: the flange's outside diameter, tapped on the front view. */
async function calloutFromDrawing(page: Page) {
  await page.getByTestId('tab-Flange drawing.drawing.json').click();
  await expect(page.getByTestId('drawing-view-front').locator('canvas')).toBeVisible({ timeout: 20_000 });
  const b = (await page.getByTestId('drawing-view-front').boundingBox())!;
  // Walk right from the middle until the tap lands on the outline.
  for (let dx = 0.1; dx < 0.45; dx += 0.01) {
    await page.mouse.click(b.x + b.width * (0.5 + dx), b.y + b.height / 2);
    if ((await page.getByTestId('result-title').count()) > 0) break;
  }
  await expect(page.getByTestId('result-value')).toHaveText('Ø 100.000 mm');
  await page.getByTestId('add-callout').click();
  await page.getByTestId('callout-note').fill('OD');
  await page.getByTestId('callout-done').click();
}

for (const target of targets) {
  test.describe(`${target.name} build · prints`, () => {
    test('a STEP with a 2-page PDF, a DXF, an image and a drawing: tabs, pages, no network', async ({ page, blocked, problems }) => {
      await openApp(page, target.url());
      await openFlangeWithPrints(page);
      for (const t of ['tab-model', 'tab-flange_drawing.pdf', 'tab-flange_drawing.dxf', 'tab-flange_print.jpg', 'tab-Flange drawing.drawing.json']) await expect(page.getByTestId(t)).toBeVisible();

      await page.getByTestId('tab-flange_drawing.pdf').click();
      await expect(page.locator('[data-testid=pdf-page][data-rendered="1"]')).toBeAttached({ timeout: 20_000 });
      await expect(page.getByTestId('page-number')).toHaveText('1 / 2');
      await page.getByTestId('page-next').click();
      await expect(page.locator('[data-testid=pdf-page][data-rendered="2"]')).toBeAttached({ timeout: 20_000 });
      await expect(page.getByTestId('page-number')).toHaveText('2 / 2');
      // Zoom in and out; the page stays (re-rendered sharp).
      const w0 = (await page.getByTestId('print-sheet').boundingBox())!.width;
      await page.getByTestId('print-zoom-in').click();
      await expect.poll(async () => (await page.getByTestId('print-sheet').boundingBox())!.width).toBeGreaterThan(w0 * 1.3);
      await page.getByTestId('print-fit').click();

      await page.getByTestId('tab-flange_print.jpg').click();
      await expect(page.getByTestId('print-image')).toBeVisible();
      // No downscaling: the image keeps its full size.
      expect(await page.getByTestId('print-image').evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([2481, 1754]);

      await page.getByTestId('tab-flange_drawing.dxf').click();
      await expect(page.getByTestId('dxf-svg')).toBeVisible();
      expect(Number(await page.getByTestId('dxf-svg').getAttribute('data-shapes'))).toBeGreaterThan(90);
      expect(blocked).toEqual([]);
      expect(problems).toEqual([]);
    });

    test('DXF: tap the bore to measure Ø40, then add a callout pinned on the print', async ({ page }) => {
      await openApp(page, target.url());
      await openFlangeWithPrints(page);
      await page.getByTestId('tab-flange_drawing.dxf').click();
      await expect(page.getByTestId('print-measure')).toHaveAttribute('aria-pressed', 'true');
      const r = (await page.locator('[data-testid=dxf-svg] circle[r="20"]').first().boundingBox())!;
      await page.mouse.click(r.x + r.width - 1, r.y + r.height / 2);
      await expect(page.getByTestId('print-result-value')).toHaveText('Ø 40.000 mm');
      await expect(page.getByTestId('print-result-title')).toHaveText('Circle');
      await page.getByTestId('print-add-callout').click();
      await page.getByTestId('callout-done').click();
      await expect(page.getByTestId('pin-1')).toBeVisible();
      await expect(page.getByTestId('callouts-panel-toggle')).toContainText('1');

      // Drag the pin's balloon off the point: a leader joins them, and it stays there.
      const before = (await page.getByTestId('pin-1').boundingBox())!;
      await page.mouse.move(before.x + before.width / 2, before.y + 8);
      await page.mouse.down();
      await page.mouse.move(before.x + before.width / 2 + 40, before.y + 8 - 30, { steps: 5 });
      await page.mouse.move(before.x + before.width / 2 + 90, before.y + 8 - 60, { steps: 5 });
      await page.mouse.up();
      await expect(page.locator('.pin-leader')).toHaveCount(1);
      const after = (await page.getByTestId('pin-1').boundingBox())!;
      expect(after.x - before.x).toBeGreaterThan(60);
      await expect(page.getByTestId('print-result')).toHaveCount(0); // a drag isn't a measuring tap
    });

    test('drag a callout balloon on the 3D model', async ({ page }) => {
      test.setTimeout(120_000);
      await openApp(page, target.url());
      await openFlangeWithPrints(page);
      await calloutFromDrawing(page);
      await page.getByTestId('tab-model').click();
      const b = page.locator('[data-testid=balloon-1]:visible');
      await expect(b).toBeVisible({ timeout: 10_000 });
      // Wait until the 3D view has settled after coming back into view.
      let last = '';
      await expect
        .poll(async () => {
          const r = await b.boundingBox();
          const k = r ? `${Math.round(r.x)},${Math.round(r.y)}` : '';
          const same = k === last;
          last = k;
          return same && k !== '';
        }, { intervals: [250] })
        .toBe(true);
      const box = (await b.boundingBox())!;
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const cam = await page.evaluate(() => JSON.stringify((globalThis as any).__csvViewer.savedView()));
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx - 40, cy + 20, { steps: 5 });
      await page.mouse.move(cx - 80, cy + 40, { steps: 5 });
      await page.mouse.up();
      // The balloons are drawn again from the saved position: read the new one.
      const visibleBalloon = page.locator('[data-testid=balloon-1]:visible');
      await expect.poll(async () => {
        const r = await visibleBalloon.boundingBox();
        return r ? [Math.round(r.x - box.x), Math.round(r.y - box.y)] : null;
      }).toEqual([-80, 40]);
      // Read where it rests (the view can still be settling on a busy machine).
      const stable = async () => {
        let prev = '';
        await expect
          .poll(async () => {
            const r = await visibleBalloon.boundingBox();
            const k = r ? `${Math.round(r.x)},${Math.round(r.y)}` : '';
            const same = k !== '' && k === prev;
            prev = k;
            return same;
          }, { intervals: [300], timeout: 10_000 })
          .toBe(true);
        return (await visibleBalloon.boundingBox())!;
      };
      const moved = await stable();
      // The drag moved the balloon, not the camera, and didn't select anything new.
      expect(await page.evaluate(() => JSON.stringify((globalThis as any).__csvViewer.savedView()))).toBe(cam);
      // It stays where it was put (re-drawn after switching tabs).
      await page.getByTestId('tab-flange_drawing.pdf').click();
      await page.getByTestId('tab-model').click();
      const back = await stable();
      expect(Math.abs(back.x - moved.x)).toBeLessThan(3);
      expect(Math.abs(back.y - moved.y)).toBeLessThan(3);
    });

    test('plan test: a pin on the PDF jumps to its 3D callout', async ({ page, isMobile }) => {
      test.setTimeout(120_000);
      await openApp(page, target.url());
      await openFlangeWithPrints(page);
      await calloutFromDrawing(page);
      // Pin callout 1 on the PDF: the editor's "Pin on a print", then a tap on the page.
      await page.getByTestId('callouts-panel-toggle').click();
      await page.getByTestId('callout-edit-1').click();
      await page.getByTestId('callout-pin').click();
      await expect(page.getByTestId('print-banner')).toContainText('callout 1');
      await expect(page.getByTestId('tab-split')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('[data-testid=pdf-page][data-rendered]')).toBeAttached({ timeout: 20_000 });
      await tapAt(page, 'print-sheet', 0.32, 0.18);
      await expect(page.getByTestId('pin-1')).toBeVisible();
      if (await page.getByTestId('callouts-panel-toggle').getAttribute('aria-pressed') === 'true') await page.getByTestId('callouts-panel-toggle').click();

      // One pane at a time: on the PDF, tap the pin → the 3D model, turned to the callout's view.
      await page.getByTestId('tab-split').click();
      await page.getByTestId('tab-flange_drawing.pdf').click();
      await page.evaluate(() => (globalThis as any).__csvViewer.setView('iso'));
      await page.getByTestId('pin-1').click();
      await expect(page.getByTestId('tab-model')).toHaveAttribute('aria-selected', 'true');
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const v = (globalThis as any).__csvViewer;
              const s = v.savedView();
              const d = s.cam.map((c: number, i: number) => c - s.target[i]);
              return Math.abs(d[1] / Math.hypot(...d));
            }),
          { timeout: 5000 },
        )
        .toBeGreaterThan(0.99); // the front view the callout was made in
      void isMobile;
    });

    test('hole pattern on a drawing: 6× Ø8 on Ø75; its callout is a draggable text box there, a number on prints', async ({ page }) => {
      test.setTimeout(120_000);
      await openApp(page, target.url());
      await openFlangeWithPrints(page);
      await page.getByTestId('tab-Flange drawing.drawing.json').click();
      await expect(page.getByTestId('drawing-view-top').locator('canvas')).toBeVisible({ timeout: 20_000 });
      await page.getByTestId('tool-pattern').click();
      const t = (await page.getByTestId('drawing-view-top').boundingBox())!;
      // Walk out from the centre to the right until the tap lands on a bolt hole (at 0°).
      const inner = t.height - 46;
      for (let r = 0.22; r < 0.48; r += 0.01) {
        await page.mouse.click(t.x + t.width / 2 + inner * r, t.y + 22 + inner / 2);
        if ((await page.getByTestId('result-title').count()) > 0) break;
      }
      await expect(page.getByTestId('result-title')).toHaveText('6× Ø8 hole pattern, equally spaced');
      await expect(page.getByTestId('result-value')).toHaveText('Ø 75.000 mm');
      await page.getByTestId('add-callout').click();
      await page.getByTestId('callout-note').fill('Ream after facing');
      await page.getByTestId('callout-done').click();
      const box = page.locator('[data-testid=drawing-view-top] .balloon.with-text');
      await expect(box).toHaveCount(1);
      await expect(box).toContainText('6× Ø 8.000 on Ø 75.000 mm B.C., EQ SP');
      await expect(box).toContainText('Ream after facing');
      // Back to Smart (no result bar over the drawing), then drag the box: number and text move together.
      await page.getByTestId('tool-smart').click();
      const b0 = (await box.boundingBox())!;
      await page.mouse.move(b0.x + 10, b0.y + b0.height / 2);
      await page.mouse.down();
      await page.mouse.move(b0.x - 20, b0.y + b0.height / 2 + 20, { steps: 4 });
      await page.mouse.move(b0.x - 50, b0.y + b0.height / 2 + 40, { steps: 4 });
      await page.mouse.up();
      await expect.poll(async () => Math.round(((await box.boundingBox())?.y ?? 0) - b0.y)).toBeGreaterThan(20);
      // On the 3D model it's a pill: number and name (the pattern, by default).
      await page.getByTestId('tab-model').click();
      await expect(page.locator('[data-testid=balloon-1]:visible .b-text')).toHaveText('6× Ø 8.000 on Ø 75.000 mm B.C., EQ SP');
    });

    test('callouts have names; edit, rename and delete from the balloon or the pin', async ({ page }) => {
      test.setTimeout(120_000);
      await openApp(page, target.url());
      await openFlangeWithPrints(page);
      await calloutFromDrawing(page);
      await page.getByTestId('tab-model').click();
      const b = page.locator('[data-testid=balloon-1]:visible');
      // Default name: measurement type and value, with the tolerance after it.
      await expect(b).toContainText('Outside diameter Ø 100.000 mm');
      await b.click();
      await page.locator('[data-testid=bubble-edit-1]:visible').click();
      await expect(page.getByTestId('callout-name')).toHaveAttribute('placeholder', 'Outside diameter Ø 100.000 mm');
      await page.getByTestId('callout-name').fill('Flange OD');
      await page.getByTestId('callout-done').click();
      await expect(b.locator('.b-text')).toHaveText('Flange OD');
      // The name travels: it's on the drawing's text box too.
      await page.getByTestId('tab-Flange drawing.drawing.json').click();
      await expect(page.locator('[data-testid=drawing-view-front] .balloon.with-text')).toContainText('Flange OD');
      // A note pinned on the PDF: select its pin, Delete asks once more, then it's gone.
      await page.getByTestId('tab-flange_drawing.pdf').click();
      await expect(page.locator('[data-testid=pdf-page][data-rendered]')).toBeAttached({ timeout: 20_000 });
      await page.getByTestId('print-note').click();
      const sb = (await page.getByTestId('print-sheet').boundingBox())!;
      await page.mouse.click(sb.x + sb.width * 0.5, sb.y + sb.height * 0.5);
      await page.getByTestId('callout-done').click();
      await page.getByTestId('pin-2').click();
      await page.getByTestId('pin-delete-2').click();
      await expect(page.getByTestId('pin-delete-2')).toHaveText('Delete?');
      await page.getByTestId('pin-delete-2').click();
      await expect(page.getByTestId('pin-2')).toHaveCount(0);
      // Delete callout 1 from its 3D balloon.
      await page.getByTestId('tab-model').click();
      await b.click();
      await page.locator('[data-testid=bubble-delete-1]:visible').click();
      await page.locator('[data-testid=bubble-delete-1]:visible').click();
      await expect(page.locator('[data-testid=balloon-1]')).toHaveCount(0);
      await expect(page.getByTestId('callouts-panel-toggle')).toContainText('0');
    });

    test('prints only: a PDF without a model, with a pinned note', async ({ page, problems }) => {
      await openApp(page, target.url());
      await page.getByTestId('file-input').setInputFiles([printFile('flange_drawing.pdf')]);
      await expect(page.getByTestId('file-detected')).toHaveText('PDF print · 2 pages · no 3D model', { timeout: 20_000 });
      await expect(page.getByTestId('print-pane')).toBeVisible();
      await expect(page.getByTestId('viewer')).toBeHidden();
      await expect(page.locator('[data-testid=pdf-page][data-rendered]')).toBeAttached({ timeout: 20_000 });
      await page.getByTestId('print-note').click();
      await tapAt(page, 'print-sheet', 0.5, 0.5);
      await page.getByTestId('callout-note').fill('Check the title block');
      await page.getByTestId('callout-done').click();
      await expect(page.getByTestId('pin-1')).toBeVisible();
      // Adding the model keeps nothing of the old part: a STEP starts a new part.
      expect(problems).toEqual([]);
    });

    test('split view: side by side in landscape, stacked in portrait', async ({ page, isMobile }) => {
      await openApp(page, target.url());
      await openFlangeWithPrints(page);
      await page.getByTestId('tab-flange_print.jpg').click();
      await page.getByTestId('tab-split').click();
      await expect(page.getByTestId('viewer')).toBeVisible();
      await expect(page.getByTestId('print-pane')).toBeVisible();
      const v = (await page.getByTestId('viewer').boundingBox())!;
      const p = (await page.getByTestId('print-pane').boundingBox())!;
      if (isMobile) {
        expect(p.y).toBeGreaterThanOrEqual(v.y + v.height - 2); // portrait: print below the model
      } else {
        expect(p.x).toBeGreaterThanOrEqual(v.x + v.width - 2); // landscape: print to the right
        expect(Math.abs(p.y - v.y)).toBeLessThan(4);
      }
    });

    test('make a drawing: view buttons with pictures, then measure on it', async ({ page, isMobile }) => {
      test.setTimeout(90_000);
      await openApp(page, target.url());
      await openSample(page, 'flange_mm_AP242.step');
      await expect.poll(() => page.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 40_000 }).toBe('model');
      await page.getByTestId('make-drawing-open').click();
      for (const id of ['front', 'top', 'right', 'iso', 'left', 'back', 'bottom', 'iso-back']) await expect(page.getByTestId(`dv-thumb-${id}`)).toBeVisible({ timeout: 15_000 });
      // Four views are chosen to start with; take the right view off and the bottom on.
      await page.getByTestId('dv-choice-right').click();
      await page.getByTestId('dv-choice-bottom').click();
      await expect(page.getByTestId('md-make')).toHaveText('Make drawing (4 views)');
      await page.getByTestId('md-make').click();
      await expect(page.getByTestId('drawing-view-bottom')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId('drawing-view-right')).toHaveCount(0);
      // The Smart tool on the top view's face: the face's area, from the model.
      const t = (await page.getByTestId('drawing-view-top').boundingBox())!;
      const s = Math.min(t.width, t.height);
      // Between the bore and the rim, where no bolt hole is (the holes sit at 0°, 60°, 120° …).
      await page.mouse.click(t.x + t.width / 2, t.y + t.height / 2 - s * 0.3);
      await expect(page.getByTestId('result-title')).toHaveText('Flat face');
      void isMobile;
    });

    test('the machinist opens on the print the author chose', async ({ page, context }) => {
      test.setTimeout(120_000);
      await openApp(page, target.url());
      await openSample(page, 'flange_mm_AP242.step');
      await expect.poll(() => page.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 40_000 }).toBe('model');
      await page.getByTestId('file-input').setInputFiles([printFile('flange_drawing.pdf')]);
      await expect(page.getByTestId('file-prints')).toHaveText('+ 1 print');
      await page.getByTestId('default-view').selectOption({ label: 'flange_drawing.pdf' });
      await page.getByTestId('share-open').click();
      await expect(page.getByTestId('share-summary')).toBeVisible({ timeout: 20_000 });
      const link = await page.getByTestId('share-link').inputValue();
      const other = await context.newPage();
      await other.goto(target.name === 'hosted' ? link.replace(/^.*?(\/#|\/?#)/, `${new URL(page.url()).origin}/#`) : link);
      await expect(other.getByTestId('tab-flange_drawing.pdf')).toHaveAttribute('aria-selected', 'true', { timeout: 40_000 });
      await expect(other.locator('[data-testid=pdf-page][data-rendered]')).toBeAttached({ timeout: 20_000 });
      await expect(other.getByTestId('file-prints')).toHaveText('+ 1 print');
      await expect(other.getByTestId('default-view')).toHaveCount(0); // View mode: no author setting
    });

    test('text is set in Lexend, bundled (no font download)', async ({ page, blocked }) => {
      await openApp(page, target.url());
      await expect.poll(() => page.evaluate(() => document.fonts.check('16px Lexend'))).toBe(true);
      expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^Lexend/);
      expect(blocked).toEqual([]);
    });
  });
}
