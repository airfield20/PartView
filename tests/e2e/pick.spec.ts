/**
 * M3 — Picking and B-rep data. Both builds; other hosts blocked.
 * Plan test: tap the cube's hole and read "cylinder, radius 10.000 mm"; tap a flat face and read its plane normal.
 */
import { appLongTasks, expect, findPick, openApp, openStep, settle, targets, test } from './fixtures';

const panel = (page: import('@playwright/test').Page) => page.getByTestId('pick-headline');
const highlighted = (page: import('@playwright/test').Page) =>
  page.evaluate(() => !!(globalThis as any).__csvViewer.scene.getObjectByName('pick-highlight'));

for (const target of targets) {
  test.describe(`${target.name} build · picking`, () => {
    test('cube: hole, flat face, rim, straight edge and corner', async ({ page, isMobile, problems }) => {
      test.skip(isMobile, 'mouse clicks; touch is covered below');
      await openApp(page, target.url());
      await openStep(page, 'cube_hole_AP214IS.step');

      const hole = await findPick(page, 'face', 'cylinder');
      expect(hole).not.toBeNull();
      await page.mouse.click(hole!.x, hole!.y);
      await expect(panel(page)).toHaveText('cylinder, radius 10.000 mm');
      await expect(page.getByTestId('pick-panel')).toContainText('Diameter20.000 mm');
      expect(await highlighted(page)).toBe(true);

      const flat = await findPick(page, 'face', 'plane');
      await page.mouse.click(flat!.x, flat!.y);
      await expect(panel(page)).toHaveText(/^plane, normal \((-?[01]\.000, ){2}-?[01]\.000\)$/);

      const rim = await findPick(page, 'edge', 'circle');
      await page.mouse.click(rim!.x, rim!.y);
      await expect(panel(page)).toHaveText('circle, radius 10.000 mm');

      const line = await findPick(page, 'edge', 'line');
      await page.mouse.click(line!.x, line!.y);
      await expect(panel(page)).toHaveText('line, length 50.000 mm');

      const corner = await findPick(page, 'vertex', null);
      await page.mouse.click(corner!.x, corner!.y);
      await expect(panel(page)).toHaveText(/^vertex \(((0|50)\.000, ){2}(0|50)\.000\) mm$/);
      expect(problems).toEqual([]);
    });

    test('clear with Escape or a tap on empty space; dragging never picks', async ({ page, isMobile }) => {
      test.skip(isMobile, 'mouse');
      await openApp(page, target.url());
      await openStep(page, 'cube_hole_AP214IS.step');
      const hole = (await findPick(page, 'face', 'cylinder'))!;
      await page.mouse.click(hole.x, hole.y);
      await expect(panel(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('pick-panel')).toBeHidden();
      expect(await highlighted(page)).toBe(false);

      await page.mouse.click(hole.x, hole.y);
      await expect(panel(page)).toBeVisible();
      const box = (await page.getByTestId('viewer').boundingBox())!;
      await page.mouse.click(box.x + box.width - 40, box.y + box.height / 2); // empty background, clear of panels
      await expect(page.getByTestId('pick-panel')).toBeHidden();

      // A drag that starts on the hole orbits instead of picking.
      await page.mouse.move(hole.x, hole.y);
      await page.mouse.down();
      await page.mouse.move(hole.x + 60, hole.y + 20, { steps: 8 });
      await page.mouse.up();
      await settle(page);
      await expect(page.getByTestId('pick-panel')).toBeHidden();
    });

    const FEATURES: [string, 'face' | 'edge', string, RegExp | string][] = [
      ['flange_mm_AP242.step', 'face', 'cone', 'cone, included angle 90.000°'],
      ['flange_mm_AP242.step', 'face', 'cylinder', /^cylinder, radius (4|20|50)\.000 mm$/],
      ['shaft_mm_AP203.step', 'face', 'torus', 'torus, tube radius 1.000 mm'],
      ['bracket_inch_AP214.step', 'face', 'cylinder', 'cylinder, radius 3.175 mm'],
      ['spike_mixed_mm.step', 'face', 'sphere', 'sphere, radius 15.000 mm'],
    ];
    for (const [file, kind, type, text] of FEATURES) {
      test(`${file}: a ${type} reads "${String(text)}"`, async ({ page, isMobile }) => {
        test.skip(isMobile, 'mouse');
        await openApp(page, target.url());
        await openStep(page, file);
        let pt = await findPick(page, kind, type, 'mouse', 4);
        if (!pt) {
          // Not visible from the iso view: try the top view.
          await page.getByTestId('view-top').click();
          await settle(page);
          pt = await findPick(page, kind, type, 'mouse', 3);
        }
        expect(pt, `${type} on ${file}`).not.toBeNull();
        await page.mouse.click(pt!.x, pt!.y);
        await expect(panel(page)).toHaveText(text);
      });
    }

    test('touch: a tap on the hole reads its radius; edges snap within a finger-sized radius', async ({ page, isMobile }) => {
      test.skip(!isMobile, 'phone project');
      await openApp(page, target.url());
      await page.getByTestId('files-toggle').click(); // sheet would cover part of the view
      await openStep(page, 'cube_hole_AP214IS.step');
      await page.getByTestId('files-toggle').click();
      await settle(page);
      const hole = await findPick(page, 'face', 'cylinder', 'touch', 4);
      expect(hole).not.toBeNull();
      await page.touchscreen.tap(hole!.x, hole!.y);
      await expect(panel(page)).toHaveText('cylinder, radius 10.000 mm');
      const line = await findPick(page, 'edge', 'line', 'touch', 4);
      await page.touchscreen.tap(line!.x, line!.y);
      await expect(panel(page)).toHaveText('line, length 50.000 mm');
    });

    test('no main-thread task over 50 ms while picking, even on the 400-hole plate', async ({ page, browser, browserName, isMobile }) => {
      test.skip(browserName !== 'chromium' || isMobile, 'Chrome trace, mouse');
      test.setTimeout(120_000);
      await openApp(page, target.url());
      await openStep(page, 'plate_400_holes_mm.step');
      const pts = [await findPick(page, 'face', 'cylinder', 'mouse', 3), await findPick(page, 'edge', 'circle', 'mouse', 6), await findPick(page, 'face', 'plane', 'mouse', 6)];
      expect(pts.every(Boolean)).toBe(true);
      const long = await appLongTasks(browser, page, async () => {
        for (const p of pts) {
          await page.mouse.click(p!.x, p!.y);
          await expect(page.getByTestId('pick-panel')).toBeVisible();
        }
        await settle(page);
      });
      expect(long).toEqual([]);
    });
  });
}
