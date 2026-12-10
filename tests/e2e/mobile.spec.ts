import { camera, canvasCenter, expect, openApp, sameDir, settle, STEP_FILE, targets, test } from './fixtures';

/** Phone-only checks: touch gestures through CDP (Chromium), bottom sheet and touch-target sizes. */
for (const target of targets) {
  test.describe(`${target.name} build on a phone`, () => {
    test.beforeEach(({ isMobile, browserName }) => {
      test.skip(!isMobile || browserName !== 'chromium', 'phone project only');
    });

    test('one finger orbits, two fingers pinch-zoom', async ({ page, context }) => {
      await openApp(page, target.url());
      await settle(page);
      const cdp = await context.newCDPSession(page);
      const c = await canvasCenter(page);
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: { x: number; y: number }[]) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ ...p, id })) });

      const start = await camera(page);
      await touch('touchStart', [c]);
      for (let i = 1; i <= 10; i++) await touch('touchMove', [{ x: c.x + i * 12, y: c.y + i * 3 }]);
      await touch('touchEnd', []);
      await settle(page);
      const orbited = await camera(page);
      expect(sameDir(start, orbited)).toBe(false);

      // Pinch outwards = zoom in.
      await touch('touchStart', [
        { x: c.x - 30, y: c.y },
        { x: c.x + 30, y: c.y },
      ]);
      for (let i = 1; i <= 10; i++) {
        await touch('touchMove', [
          { x: c.x - 30 - i * 8, y: c.y },
          { x: c.x + 30 + i * 8, y: c.y },
        ]);
      }
      await touch('touchEnd', []);
      await settle(page);
      expect((await camera(page)).dist).toBeLessThan(orbited.dist * 0.9);
    });

    test('buttons are finger-sized and the open file shows in the header', async ({ page }) => {
      await openApp(page, target.url());
      // View cube corner spheres are the one exception: 30 px, so they don't cover the cube's faces.
      const c = (await page.getByTestId('view-corner-top-front-right').boundingBox())!;
      expect(Math.min(c.width, c.height)).toBeGreaterThanOrEqual(30);
      // Compact phone layout (user request after M9): header buttons 38 px, camera controls 34 px.
      for (const [id, min] of [['open-files', 38], ['share-open', 38], ['fit-view', 34], ['projection-ortho', 34], ['projection-persp', 34]] as const) {
        const b = (await page.getByTestId(id).boundingBox())!;
        expect(b.height, id).toBeGreaterThanOrEqual(min);
        expect(b.width, id).toBeGreaterThanOrEqual(min);
      }
      await expect(page.getByTestId('file-empty')).toBeVisible();
      await page.getByTestId('file-input').setInputFiles(STEP_FILE);
      await expect(page.getByTestId('file-name')).toBeVisible();
      await expect(page.getByTestId('file-detected')).toBeVisible({ timeout: 30_000 });
      // The header leaves the 3D view at least half the screen.
      const vb = (await page.getByTestId('viewer').boundingBox())!;
      expect(vb.height).toBeGreaterThan(page.viewportSize()!.height * 0.5);
    });
  });
}
