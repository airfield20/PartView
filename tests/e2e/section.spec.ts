/**
 * Section plane (user request): cut along X, Y or Z, parallel to a tapped flat face, or through a
 * hole's axis; move it with the slider or a typed value; flip it; the cut faces are filled; what
 * the cut hides can't be picked.
 */
import type { Page } from '@playwright/test';
import { expect, openApp, openSample, settle, targets, test } from './fixtures';

const loaded = (page: Page) => expect.poll(() => page.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 40_000 }).toBe('model');
const screenOf = (page: Page, p: [number, number, number]) =>
  page.evaluate((p) => {
    const v = (globalThis as any).__csvViewer;
    const q = v.active.position.clone().set(...p).project(v.active);
    const r = v.container.getBoundingClientRect();
    return { x: r.left + ((q.x + 1) / 2) * r.width, y: r.top + ((1 - q.y) / 2) * r.height };
  }, p);
const section = (page: Page) => page.evaluate(() => (globalThis as any).__csvStore.getState().section);

for (const target of targets) {
  test.describe(`${target.name} build · section plane`, () => {
    test('cut along Y: filled cut face, slider and typed value, flip, cut-away geometry not pickable, off', async ({ page }) => {
      await openApp(page, target.url());
      await openSample(page, 'flange_mm_AP242.step');
      await loaded(page);
      await page.getByTestId('section-toggle').click();
      await expect(page.getByTestId('section-panel')).toBeVisible();
      await page.getByTestId('section-y').click();
      await expect(page.getByTestId('section-toggle')).toHaveAttribute('aria-pressed', 'true');
      let s = await section(page);
      expect(s.mode).toBe('y');
      expect(s.d).toBeCloseTo(0, 6); // halfway through the part
      // Read from the zero (the box corner, y = −50).
      await expect(page.getByTestId('section-value')).toHaveValue('50.000');
      expect(await page.evaluate(() => !!(globalThis as any).__csvViewer.scene.getObjectByName('section-cap'))).toBe(true);
      await page.evaluate(() => (globalThis as any).__csvViewer.setView('iso'));
      await settle(page);
      await page.screenshot({ path: test.info().outputPath('section-y.png') });
      // The hidden half can't be picked: a point on it picks nothing from there.
      const hiddenSide = s.flip ? -1 : 1;
      const far = await screenOf(page, [0, hiddenSide * 49, 12]);
      const p = await page.evaluate(([x, y]) => (globalThis as any).__csvViewer.pick(x, y, 'mouse'), [far.x, far.y]);
      if (p) expect(p.point[1] * hiddenSide).toBeLessThanOrEqual(1e-3);
      // Typed value: 30 from the zero is y = −20.
      await page.getByTestId('section-value').fill('30');
      await page.getByTestId('section-value').press('Enter');
      await expect.poll(async () => (await section(page)).d).toBeCloseTo(-20, 6);
      // Flip.
      const before = (await section(page)).flip;
      await page.getByTestId('section-flip').click();
      expect((await section(page)).flip).toBe(!before);
      // Off.
      await page.getByTestId('section-off').click();
      expect(await section(page)).toBeNull();
      expect(await page.evaluate(() => !!(globalThis as any).__csvViewer.scene.getObjectByName('section-cap'))).toBe(false);
    });

    test('Face: a flat face cuts parallel to it; a hole cuts through its axis', async ({ page, isMobile }) => {
      await openApp(page, target.url());
      await openSample(page, 'flange_mm_AP242.step');
      await loaded(page);
      await page.evaluate(() => (globalThis as any).__csvViewer.setView('top'));
      await settle(page);
      await page.getByTestId('section-toggle').click();
      await page.getByTestId('section-face').click();
      await expect(page.getByTestId('section-hint')).toBeVisible();
      // The top face (z = 12), away from the holes.
      const top = await screenOf(page, [0, -44, 12]);
      if (isMobile) await page.touchscreen.tap(top.x, top.y);
      else await page.mouse.click(top.x, top.y);
      await expect.poll(async () => (await section(page))?.mode).toBe('face');
      const s = await section(page);
      expect(Math.abs(s.n[2])).toBeCloseTo(1, 6);
      expect(s.ref * s.n[2]).toBeCloseTo(12, 6);
      // No measurement was started by that tap.
      expect(await page.evaluate(() => (globalThis as any).__csvStore.getState().measure.picks.length)).toBe(0);
      // The centre bore: a cut through its axis, facing the camera.
      await page.getByTestId('section-off').click();
      await page.evaluate(() => (globalThis as any).__csvViewer.setView('iso'));
      await settle(page);
      let wall: { x: number; y: number } | null = null;
      for (let t = 5; t < 45 && !wall; t += 1) {
        const at = await screenOf(page, [-t * Math.SQRT1_2, t * Math.SQRT1_2, 6]);
        const p = await page.evaluate(([x, y]) => (globalThis as any).__csvViewer.pick(x, y, 'mouse', ['face']), [at.x, at.y]);
        if (p && Math.abs(p.point[2] - 6) < 5 && Math.hypot(p.point[0], p.point[1]) < 40) wall = at;
      }
      expect(wall).not.toBeNull();
      await page.getByTestId('section-face').click();
      if (isMobile) await page.touchscreen.tap(wall!.x, wall!.y);
      else await page.mouse.click(wall!.x, wall!.y);
      await expect.poll(async () => (await section(page))?.mode).toBe('axis');
      const a = await section(page);
      expect(Math.abs(a.n[2])).toBeLessThan(1e-6); // square to the bore's axis (Z)
      expect(a.d).toBeCloseTo(0, 6); // through the axis
      await expect(page.getByTestId('section-value')).toHaveValue('0.000');
    });
  });
}
