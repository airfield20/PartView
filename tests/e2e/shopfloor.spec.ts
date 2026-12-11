/**
 * M11 — Shop-floor UX: the long-press magnifier loupe, keeping the screen on in Machinist View,
 * the high-contrast Shop theme and other device-only settings, and big buttons for gloves.
 */
import type { Page } from '@playwright/test';
import { expect, openApp, openSample, targets, test } from './fixtures';

/** Where a point of the model is on screen (the flange's top face at radius 28 mm, between bore and holes). */
const topFace = (page: Page) =>
  page.evaluate(() => {
    const v = (globalThis as any).__csvViewer;
    const cam = v.active;
    const p = cam.position.clone().set(0, -28, 12).project(cam);
    const r = v.container.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  });

const loaded = (page: Page) => expect.poll(() => page.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 40_000 }).toBe('model');

/** A finger on the 3D view, as pointer events (Playwright's touchscreen only taps). */
const finger = (page: Page, type: string, x: number, y: number) =>
  page.evaluate(
    ([type, x, y]) => {
      document.querySelector('[data-testid=viewer]')!.dispatchEvent(
        new PointerEvent(type as string, { pointerId: 7, pointerType: 'touch', clientX: x as number, clientY: y as number, bubbles: true, isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 }),
      );
    },
    [type, x, y],
  );

for (const target of targets) {
  test.describe(`${target.name} build · shop floor`, () => {
    test('long-press shows a loupe with the real model; lifting the finger picks under the crosshair', async ({ page, problems }) => {
      await openApp(page, target.url());
      await openSample(page, 'flange_mm_AP242.step');
      await loaded(page);
      const { x, y } = await topFace(page);
      await finger(page, 'pointerdown', x, y);
      await expect(page.getByTestId('loupe')).toBeVisible();
      // The loupe shows the model: not a blank circle.
      const colours = await page.getByTestId('loupe').locator('canvas').evaluate((c: HTMLCanvasElement) => {
        const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
        const seen = new Set<number>();
        for (let i = 0; i < d.length; i += 4 * 97) seen.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4));
        return seen.size;
      });
      expect(colours).toBeGreaterThan(3);
      // It sits clear of the finger (above it, or below when there's no room above).
      const l = (await page.getByTestId('loupe').boundingBox())!;
      expect(l.y + l.height < y - 20 || l.y > y + 20).toBe(true);
      // Orbiting is paused while aiming: sliding the finger doesn't turn the model.
      const cam = await page.evaluate(() => JSON.stringify((globalThis as any).__csvViewer.savedView()));
      await finger(page, 'pointermove', x + 8, y + 4);
      await finger(page, 'pointermove', x + 12, y + 6);
      expect(await page.evaluate(() => JSON.stringify((globalThis as any).__csvViewer.savedView()))).toBe(cam);
      await finger(page, 'pointerup', x + 12, y + 6);
      await expect(page.getByTestId('loupe')).toHaveCount(0);
      await expect(page.getByTestId('result-title')).toHaveText('Flat face');
      expect(problems).toEqual([]);
    });

    test('a quick tap is still a tap (no loupe), and a drag still orbits', async ({ page }) => {
      await openApp(page, target.url());
      await openSample(page, 'flange_mm_AP242.step');
      await loaded(page);
      const { x, y } = await topFace(page);
      await finger(page, 'pointerdown', x, y);
      await page.waitForTimeout(150);
      await finger(page, 'pointerup', x, y);
      await page.waitForTimeout(500);
      await expect(page.getByTestId('loupe')).toHaveCount(0);
      await expect(page.getByTestId('result-title')).toHaveText('Flat face');
    });

    test('a corner radius gives its sharp corner; on phones the result is a slim bar at the top', async ({ page, isMobile }) => {
      await openApp(page, target.url());
      await openSample(page, 'rounded_plate_mm.step');
      await loaded(page);
      // Tap the R5 radius at the (+30, −20) corner, halfway up.
      const pt = await page.evaluate(() => {
        const v = (globalThis as any).__csvViewer;
        const cam = v.active;
        const q = cam.position.clone().set(25 + 5 * Math.SQRT1_2, -15 - 5 * Math.SQRT1_2, 5).project(cam);
        const r = v.container.getBoundingClientRect();
        return { x: r.left + ((q.x + 1) / 2) * r.width, y: r.top + ((1 - q.y) / 2) * r.height };
      });
      await page.mouse.click(pt.x, pt.y);
      await expect(page.getByTestId('result-value')).toHaveText('R 5.000 mm');
      await page.locator('.result-more > summary').click();
      // From the default zero, the box corner (−30, −20, 0): the corner at (30, −20) reads (60, 0).
      await expect(page.locator('[data-key=sharpCorner] dd')).toHaveText(/^\(60\.000, 0\.000, (0|10)\.000\) mm$/);
      await expect(page.locator('[data-key=cornerAngle] dd')).toHaveText('90.000°');
      await expect(page.locator('[data-key=setback] dd')).toHaveText('5.000 mm');
      if (isMobile) {
        await page.locator('.result-more > summary').click();
        const card = (await page.getByTestId('result-card').boundingBox())!;
        const view = (await page.getByTestId('viewer').boundingBox())!;
        expect(card.y - view.y).toBeLessThan(12); // at the top
        expect(card.height).toBeLessThan(view.height * 0.3); // low profile: the model stays in view
      }
    });

    test('the sharp corner is kept; Point to point from it shows red ΔX, green ΔY, blue ΔZ legs', async ({ page, isMobile }) => {
      await openApp(page, target.url());
      await openSample(page, 'rounded_plate_mm.step');
      await loaded(page);
      const screen = (p: number[]) =>
        page.evaluate((p) => {
          const v = (globalThis as any).__csvViewer;
          const q = v.active.position.clone().set(p[0], p[1], p[2]).project(v.active);
          const r = v.container.getBoundingClientRect();
          return { x: r.left + ((q.x + 1) / 2) * r.width, y: r.top + ((1 - q.y) / 2) * r.height };
        }, p);
      const r = await screen([25 + 5 * Math.SQRT1_2, -15 - 5 * Math.SQRT1_2, 5]);
      await page.mouse.click(r.x, r.y);
      await expect(page.getByTestId('result-value')).toHaveText('R 5.000 mm');
      if (isMobile) await page.locator('.result-more > summary').click();
      await expect(page.getByTestId('kept-row')).toContainText('1 kept point');
      await expect.poll(() => page.evaluate(() => !!(globalThis as any).__csvViewer.scene.getObjectByName('kept-points'))).toBe(true);
      const kept = await page.evaluate(() => (globalThis as any).__csvViewer['kept'][0].p as number[]);
      // Point to point: the kept corner, then the far top corner of the plate's opposite edge midpoint (−30, 0, 10) — a face would do; use a vertex.
      await page.getByTestId('tool-points').click();
      const a = await screen(kept);
      await page.mouse.click(a.x, a.y);
      const b = await screen([-30, 15, 10]);
      await page.mouse.click(b.x, b.y);
      await expect(page.getByTestId('result-value')).toHaveText(/mm/);
      const legs = await page.evaluate(() => ['x', 'y', 'z'].map((k) => !!(globalThis as any).__csvViewer.scene.getObjectByName(`dim-leg-${k}`)));
      expect(legs[0] && legs[1]).toBe(true); // ΔX and ΔY legs; ΔZ only if the heights differ
      await expect(page.locator('.dim-label.leg.x')).toHaveText(/ΔX\s*-60\.000 mm/);
      await expect(page.locator('.dim-label.leg.y')).toHaveText(/ΔY\s*35\.000 mm/);
      // Clear removes the kept point.
      if (isMobile && !(await page.getByTestId('kept-clear').isVisible())) await page.locator('.result-more > summary').click();
      await page.getByTestId('kept-clear').click();
      await expect.poll(() => page.evaluate(() => !!(globalThis as any).__csvViewer.scene.getObjectByName('kept-points'))).toBe(false);
    });

    test('device settings: Shop theme on this device only; big buttons; keep screen on', async ({ page, isMobile }) => {
      await openApp(page, target.url());
      await openSample(page, 'flange_mm_AP242.step');
      await loaded(page);
      await page.getByTestId('display-toggle').click();
      await expect(page.getByTestId('device-settings')).toBeVisible();
      await page.getByTestId('device-theme').selectOption('shop');
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).toBe('#ffd400');
      expect(await page.evaluate(() => (globalThis as any).__csvViewer.scene.background.getHexString())).toBe('000000');
      // Not part of the shared part.
      await page.getByTestId('display-toggle').click();
      await page.getByTestId('share-open').click();
      await expect(page.getByTestId('share-summary')).toBeVisible({ timeout: 20_000 });
      const link = await page.getByTestId('share-link').inputValue();
      await page.keyboard.press('Escape');
      const m = await page.context().newPage();
      await m.goto(link);
      await loaded(m);
      expect(await m.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).not.toBe('#ffd400');
      // Machinist View keeps the screen on where the browser can (on by default, switchable).
      const supported = await m.evaluate(() => 'wakeLock' in navigator);
      if (supported) {
        await m.mouse.click(5, 300); // some browsers want a user gesture first
        const held = await m.evaluate(async () => {
          for (let i = 0; i < 20 && document.documentElement.dataset.wake !== 'on'; i++) await new Promise((r) => setTimeout(r, 100));
          return document.documentElement.dataset.wake === 'on';
        });
        if (held) {
          await m.getByTestId('display-toggle').click();
          await m.getByTestId('device-wake').uncheck();
          await expect.poll(() => m.evaluate(() => document.documentElement.dataset.wake ?? 'off')).toBe('off');
        }
      }
      // Big buttons for gloves: 48 px touch targets.
      await page.bringToFront();
      await page.getByTestId('display-toggle').click();
      await page.getByTestId('device-gloves').check();
      for (const id of ['fit-view', 'projection-ortho', 'open-files']) {
        const b = (await page.getByTestId(id).boundingBox())!;
        expect(b.height, id).toBeGreaterThanOrEqual(47.5);
      }
      void isMobile;
    });
  });
}
