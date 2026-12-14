/**
 * Model only (user request, 2026-12-14): Display → Show only the model leaves the model, its zero
 * marker and the view cube; taps don't pick; Escape or the Exit button brings everything back.
 */
import { expect, findPick, openApp, openStep, settle, targets, test } from './fixtures';

const scene = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const v = (globalThis as any).__csvViewer;
    const s = (globalThis as any).__csvStore.getState();
    return {
      model: v.scene.getObjectByName('step-model').visible,
      zero: !!v.scene.getObjectByName('zero-marker')?.visible,
      helpers: v.helpers.visible,
      dims: v.dims.visible,
      highlight: v.highlight.visible,
      picks: s.measure.picks.length,
    };
  });

for (const target of targets.filter((t) => t.name === 'single-file')) {
  test.describe(`${target.name} build · model only`, () => {
    test('shows only the model, the zero and the view cube; Escape and Exit bring the rest back', async ({ page }) => {
      await openApp(page, target.url());
      await openStep(page, 'flange_mm_AP242.step');
      // A pick and a callout, which must both disappear.
      const face = await findPick(page, 'face', 'cylinder');
      expect(face).not.toBeNull();
      await page.mouse.click(face!.x, face!.y);
      await expect.poll(async () => (await scene(page)).picks).toBe(1);
      await page.evaluate(() =>
        (globalThis as any).__csvStore.dispatch({
          type: 'manifest/extras',
          views: [],
          notepad: '',
          replies: [],
          callouts: [{ id: 'c1', n: 1, kind: 'note', refs: [], anchor: [0, 0, 12], note: '', name: 'Bore', severity: 'info', view: { cam: [1, 1, 1], target: [0, 0, 0], ortho: true }, by: 'author' }],
        }),
      );
      await expect(page.getByTestId('callout-layer')).toBeVisible();

      await page.getByTestId('display-toggle').click();
      await page.getByTestId('display-showcase').click();
      for (const id of ['open-files', 'workspace-tabs', 'tool-smart', 'fit-view', 'display-toggle', 'projection-toggle', 'shown-label', 'callout-layer']) {
        await expect(page.getByTestId(id), id).toBeHidden();
      }
      await expect(page.getByTestId('viewcube')).toBeVisible();
      await expect(page.getByTestId('viewer')).toBeVisible();
      expect(await scene(page)).toMatchObject({ model: true, zero: true, helpers: false, dims: false, highlight: false });

      // A click on the model picks nothing (the pick from before stays, hidden).
      await page.mouse.click(face!.x, face!.y);
      await settle(page);
      expect((await scene(page)).picks).toBe(1);
      await page.getByTestId('viewcube').getByText('TOP').click();
      await settle(page);

      // The Exit button shows while the pointer moves, and fades.
      await page.mouse.move(300, 300);
      await expect(page.getByTestId('showcase-exit')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('open-files')).toBeVisible();
      await expect(page.getByTestId('callout-layer')).toBeVisible();
      expect(await scene(page)).toMatchObject({ helpers: true, dims: true, highlight: true });

      await page.getByTestId('display-toggle').click();
      await page.getByTestId('display-showcase').click();
      await page.mouse.move(320, 320);
      await page.getByTestId('showcase-exit').click();
      await expect(page.getByTestId('tool-smart')).toBeVisible();
    });

    test('a share made with "Open in model only" opens that way, and Exit still works', async ({ page }) => {
      await openApp(page, target.url());
      await openStep(page, 'flange_mm_AP242.step');
      await page.getByTestId('share-open').click();
      await page.getByTestId('share-showcase').check();
      await expect(page.getByTestId('showcase-choice')).toContainText('Ticked');
      await expect(page.getByTestId('share-link')).toHaveValue(/#1\./, { timeout: 30_000 });
      // Packing again after the tick: wait for the link to settle.
      await page.waitForTimeout(800);
      await expect(page.getByTestId('share-packing')).toBeHidden({ timeout: 30_000 });
      const link = await page.getByTestId('share-link').inputValue();

      await page.goto('about:blank');
      await page.goto(link);
      await page.waitForFunction(() => (globalThis as any).__csvViewer?.stats().kind === 'model', null, { timeout: 60_000 });
      await expect(page.getByTestId('viewcube')).toBeVisible();
      await expect(page.getByTestId('author-mode')).toBeHidden();
      await expect(page.getByTestId('tool-smart')).toBeHidden();
      await page.mouse.move(300, 300);
      await page.getByTestId('showcase-exit').click();
      await expect(page.getByTestId('author-mode')).toBeVisible();
      // Re-shared from here, it still opens in model only.
      expect(await page.evaluate(() => (globalThis as any).__csvStore.getState().manifest.showcase)).toBe(true);
    });
  });
}
