/**
 * M2 — STEP viewing. Runs on both builds (hosted and single-file from file://) with other hosts blocked.
 */
import { resolve } from 'node:path';
import { appLongTasks, camera, expect, expected, openApp, sameDir, settle, targets, test, TEST_FILES, waitForFile, openSample, canvasCenter } from './fixtures';

const GOOD = ['cube_hole_AP214IS.step', 'cube_hole_AP242DIS.step', 'bracket_inch_AP214.step', 'flange_mm_AP242.step', 'shaft_mm_AP203.step'];
const BAD: [string, RegExp][] = [
  ['bad_truncated.step', /damaged or incomplete/],
  ['bad_not_step.step', /isn't a STEP file/],
  ['bad_empty.step', /The file is empty/],
];
const file = (n: string) => resolve(TEST_FILES, n);

const shown = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (globalThis as any).__csvViewer.stats() as { kind: string; triangles: number; edgeSegments: number });

for (const target of targets) {
  test.describe(`${target.name} build · STEP`, () => {
    for (const name of GOOD) {
      test(`renders ${name} with the right faces and units`, async ({ page, problems, blocked }) => {
        const exp = expected(name);
        await openApp(page, target.url());
        await page.getByTestId('file-input').setInputFiles(file(name));
        await waitForFile(page);
        await expect(page.getByTestId('file-detected')).toContainText(`STEP model · ${exp.brepFaces} faces`);
        await expect(page.getByTestId('file-units')).toHaveText(exp.units);
        await expect(page.getByTestId('units-badge')).toHaveText(exp.units);
        await expect(page.getByTestId('shown-label')).toHaveText(name);
        await expect(page.getByTestId('doc-title')).toHaveText(`3D Model Author View - ${name.replace(/\.step$/, '').slice(0, 8)}`);
        const s = await shown(page);
        expect(s.kind).toBe('model');
        expect(s.triangles).toBeGreaterThan(10);
        expect(s.edgeSegments).toBeGreaterThan(10);
        // The model is framed: its whole bounding box is inside the view.
        const inView = await page.evaluate(() => {
          const v = (globalThis as any).__csvViewer;
          const pos = v.scene.getObjectByName('step-model').geometry.attributes.position;
          const cam = v.camera;
          cam.updateMatrixWorld();
          const p = cam.position.clone();
          let ok = true;
          for (let i = 0; i < pos.count; i += Math.max(1, Math.floor(pos.count / 500))) {
            p.fromBufferAttribute(pos, i).project(cam);
            if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1) ok = false;
          }
          return ok;
        });
        expect(inView).toBe(true);
        expect(problems).toEqual([]);
        expect(blocked).toEqual([]);
      });
    }

    for (const [name, message] of BAD) {
      test(`explains why ${name} can't be opened`, async ({ page }) => {
        await openApp(page, target.url());
        await page.getByTestId('file-input').setInputFiles(file(name));
        await waitForFile(page);
        await expect(page.getByTestId('file-error')).toHaveText(message);
        await expect(page.getByTestId('notice')).toContainText(name);
        await expect(page.getByTestId('doc-title')).toHaveText('3D Model Author View');
        expect((await shown(page)).kind).toBe('demo');
      });
    }

    test('every test part opens from the Test parts list', async ({ page, isMobile }) => {
      test.setTimeout(120_000);
      await openApp(page, target.url());
      await page.getByTestId('test-parts-toggle').click();
      await expect(page.getByTestId('test-parts')).toBeVisible();
      await page.getByTestId('test-parts-toggle').click();
      void isMobile;
      const faces: Record<string, number> = { 'spike_mixed_mm.step': 8, 'colored_block_AP214.step': 7, 'two_bodies_AP242.step': 9 };
      for (const name of [...GOOD, 'spike_mixed_mm.step', 'colored_block_AP214.step', 'two_bodies_AP242.step']) {
        await openSample(page, name);
        // One active file: each part replaces the last.
        await expect(page.getByTestId('file-name')).toHaveText(name);
        await waitForFile(page);
        await expect(page.getByTestId('file-item')).toHaveCount(1);
        await expect(page.getByTestId('file-detected')).toContainText(`STEP model · ${faces[name] ?? expected(name).brepFaces} faces`);
      }
      for (const [name, message] of BAD) {
        await openSample(page, name);
        await expect(page.getByTestId('file-name')).toHaveText(name);
        await waitForFile(page);
        await expect(page.getByTestId('file-error')).toHaveText(message);
      }
      // Closing the file brings back the demo box.
      await page.getByRole('button', { name: `Remove ${BAD[BAD.length - 1][0]}` }).click();
      await expect(page.getByTestId('file-item')).toHaveCount(0);
      expect((await shown(page)).kind).toBe('demo');
    });

    test('view cube and standard views', async ({ page }) => {
      await openApp(page, target.url());
      await page.getByTestId('file-input').setInputFiles(file('bracket_inch_AP214.step'));
      await waitForFile(page);
      const views: [string, number[]][] = [
        ['top', [0, 0, 1]],
        ['front', [0, -1, 0]],
        ['right', [1, 0, 0]],
        ['back', [0, 1, 0]],
        ['left', [-1, 0, 0]],
        ['bottom', [0, 0, -1]],
      ];
      for (const [view, dir] of views) {
        await page.evaluate(() => (globalThis as any).__csvViewer.resetView()); // from iso, the face we click is visible or we use the keyboard
        await page.getByTestId(`view-${view}`).focus();
        await page.keyboard.press('Enter');
        await settle(page);
        const c = await camera(page);
        dir.forEach((v, i) => expect(c.dir[i], `${view} axis ${i}`).toBeCloseTo(v, 2));
      }
      // Clicking a visible face with the pointer works too.
      await page.evaluate(() => (globalThis as any).__csvViewer.resetView());
      await settle(page);
      await page.getByTestId('view-top').click();
      await settle(page);
      expect((await camera(page)).dir[2]).toBeCloseTo(1, 2);
    });

    test('a view cube click turns the camera smoothly (about 0.8 s); reduced motion jumps', async ({ page }) => {
      await openApp(page, target.url());
      await settle(page);
      const start = await camera(page);
      await page.getByTestId('view-top').click();
      await page.waitForTimeout(250);
      const mid = await camera(page);
      expect(await page.evaluate(() => (globalThis as any).__csvViewer.animating)).toBe(true);
      // Part way: neither where it started nor at the top yet.
      expect(sameDir(mid, start, 1e-2)).toBe(false);
      expect(mid.dir[2]).toBeLessThan(0.99);
      await settle(page);
      expect((await camera(page)).dir[2]).toBeCloseTo(1, 2);

      // Grabbing the view stops the animation where it is.
      await page.getByTestId('view-front').focus(); // edge-on from the top, so use the keyboard
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      const c = await canvasCenter(page);
      await page.mouse.move(c.x, c.y);
      await page.mouse.down();
      expect(await page.evaluate(() => (globalThis as any).__csvViewer.animating)).toBe(false);
      await page.mouse.up();

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.getByTestId('view-corner-top-front-right').click();
      expect(await page.evaluate(() => (globalThis as any).__csvViewer.animating)).toBe(false);
      const d = (await camera(page)).dir;
      [1, -1, 1].forEach((v, i) => expect(d[i]).toBeCloseTo(v / Math.sqrt(3), 2));
    });

    test('ortho by default; the toggle keeps direction and apparent size', async ({ page }) => {
      await openApp(page, target.url());
      await page.getByTestId('file-input').setInputFiles(file('flange_mm_AP242.step'));
      await waitForFile(page);
      await settle(page);
      // A left/right toggle: Ortho | Persp, Ortho on by default.
      await expect(page.getByTestId('projection-toggle')).toHaveText('OrthoPersp');
      await expect(page.getByTestId('projection-ortho')).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('projection-persp')).toHaveAttribute('aria-checked', 'false');
      const o = await camera(page);
      expect(o.ortho).toBe(true);

      await page.getByTestId('projection-persp').click();
      await expect(page.getByTestId('projection-persp')).toHaveAttribute('aria-checked', 'true');
      await settle(page);
      const p = await camera(page);
      expect(p.ortho).toBe(false);
      expect(sameDir(o, p)).toBe(true);
      expect(Math.abs(p.dist - o.dist) / o.dist).toBeLessThan(0.02);

      await page.getByTestId('projection-ortho').click();
      await settle(page);
      const o2 = await camera(page);
      expect(o2.ortho).toBe(true);
      expect(Math.abs(o2.dist - o.dist) / o.dist).toBeLessThan(0.02);
    });

    test('removing the STEP file returns to the demo box and mm', async ({ page }) => {
      await openApp(page, target.url());
      await page.getByTestId('file-input').setInputFiles(file('bracket_inch_AP214.step'));
      await waitForFile(page);
      await expect(page.getByTestId('units-badge')).toHaveText('in');
      await page.getByRole('button', { name: 'Remove bracket_inch_AP214.step' }).click();
      await expect(page.getByTestId('units-badge')).toHaveText('mm');
      expect((await shown(page)).kind).toBe('demo');
      await expect(page.getByTestId('doc-title')).toHaveText('3D Model Author View');
    });

    test('a 1.6 MB part loads with staged progress; cancelling stops it and the next file still loads', async ({ page }, info) => {
      test.setTimeout(120_000);
      await openApp(page, target.url());
      const t0 = Date.now();
      await page.getByTestId('file-input').setInputFiles(file('plate_400_holes_mm.step'));
      const stage = page.getByTestId('loading-stage');
      await expect(stage).toHaveText('Importing model', { timeout: 20_000 });
      await waitForFile(page, 0, 90_000);
      const ms = Date.now() - t0;
      info.annotations.push({ type: 'load-time', description: `plate_400_holes_mm.step: ${ms} ms` });
      await expect(page.getByTestId('file-detected')).toContainText('STEP model · 406 faces');

      // Cancel a second import while OpenCascade is busy: the worker is stopped.
      await page.getByTestId('file-input').setInputFiles(file('plate_400_holes_mm.step'));
      await expect(stage).toHaveText('Importing model', { timeout: 20_000 });
      await page.getByTestId('loading-cancel').click();
      await expect(page.getByTestId('file-item')).toHaveCount(1);
      await expect(page.getByTestId('file-item')).toContainText('Cancelled');
      await expect(page.getByTestId('loading')).toBeHidden();

      // A fresh worker opens the next file, which replaces the cancelled one.
      await page.getByTestId('file-input').setInputFiles(file('cube_hole_AP214IS.step'));
      await expect(page.getByTestId('file-name')).toHaveText('cube_hole_AP214IS.step');
      await waitForFile(page);
      await expect(page.getByTestId('file-item')).toContainText('7 faces');
    });

    test('no main-thread task over 50 ms while importing and viewing a part', async ({ page, browser, browserName }, info) => {
      test.skip(browserName !== 'chromium', 'needs Chrome tracing');
      await openApp(page, target.url());
      const long = await appLongTasks(browser, page, async () => {
        for (const name of ['flange_mm_AP242.step', 'shaft_mm_AP203.step']) {
          await page.getByTestId('file-input').setInputFiles(file(name));
          await expect(page.getByTestId('file-name')).toHaveText(name);
          await waitForFile(page);
        }
        await page.getByTestId('view-top').click();
        await page.getByTestId('projection-persp').click();
        await page.getByTestId('fit-view').click();
        await settle(page);
      });
      info.annotations.push({ type: 'long-tasks', description: JSON.stringify(long) });
      expect(long).toEqual([]);
    });
  });
}
