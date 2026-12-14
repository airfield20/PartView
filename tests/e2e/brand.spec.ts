/**
 * Branding and themes (user request after M9): Portable Parts (free forever) by default; in Author mode
 * the name area shows Edit on hover; the author's icon (shrunk to 64 px, cropped square from the
 * centre), page title and theme travel in the link, and the machinist sees them without Edit.
 */
import { resolve } from 'node:path';
import { expect, openApp, openSample, TEST_FILES, targets, test } from './fixtures';

for (const target of targets) {
  test.describe(`${target.name} build · branding`, () => {
    test('name, Edit on hover, icon, title and theme travel with the part', async ({ page, context, isMobile, blocked }) => {
      test.setTimeout(90_000);
      await openApp(page, target.url());
      if (!isMobile) await expect(page.getByTestId('brand-name')).toHaveText('Portable Parts (free forever)');
      await openSample(page, 'flange_mm_AP242.step');
      await expect.poll(() => page.evaluate(() => (globalThis as any).__csvViewer?.stats().kind), { timeout: 40_000 }).toBe('model');
      if (!isMobile) {
        // Hidden until the pointer is over the name.
        await expect(page.getByTestId('brand-edit')).toHaveCSS('opacity', '0');
        await page.getByTestId('brand').hover();
        await expect(page.getByTestId('brand-edit')).toHaveCSS('opacity', '1');
        // Moving the mouse from the name onto the button keeps it shown the whole way (user report).
        const nb = (await page.getByTestId('brand').boundingBox())!;
        const eb = (await page.getByTestId('brand-edit').boundingBox())!;
        const y = nb.y + nb.height / 2;
        for (let x = nb.x + nb.width / 2; x <= eb.x + eb.width / 2; x += 4) {
          await page.mouse.move(x, y);
          expect(await page.getByTestId('brand-edit').evaluate((e) => getComputedStyle(e).opacity), `at x=${x}`).toBe('1');
        }
      }
      await page.getByTestId('brand-edit').click();
      // A 300 × 160 picture becomes a 64 × 64 icon from its centre (red edges cropped away, the white dot kept).
      await page.getByTestId('bd-icon-input').setInputFiles(resolve(TEST_FILES, 'brand-logo.png'));
      const icon = page.getByTestId('bd-icon-preview');
      await expect(icon).toBeVisible();
      const px = await icon.evaluate(async (img: HTMLImageElement) => {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const g = c.getContext('2d')!;
        g.drawImage(img, 0, 0);
        return { w: img.naturalWidth, h: img.naturalHeight, centre: [...g.getImageData(32, 32, 1, 1).data].slice(0, 3), len: img.src.length };
      });
      expect([px.w, px.h]).toEqual([64, 64]);
      expect(px.centre.every((v) => v > 230)).toBe(true); // the white dot in the middle
      expect(px.len).toBeLessThan(20_000);
      await page.getByTestId('bd-title').fill('Acme Machining');
      await page.getByTestId('theme-hacker').click();
      await page.getByTestId('bd-done').click();
      await expect(page).toHaveTitle('Acme Machining');
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())).toBe('#000000');
      expect(await page.evaluate(() => (globalThis as any).__csvViewer.scene.background.getHexString())).toBe('000000');

      await page.getByTestId('share-open').click();
      await expect(page.getByTestId('share-summary')).toBeVisible({ timeout: 20_000 });
      const link = await page.getByTestId('share-link').inputValue();
      const other = await context.newPage();
      await other.goto(target.name === 'hosted' ? link.replace(/^.*?(\/#|\/?#)/, `${new URL(page.url()).origin}/#`) : link);
      await expect(other.getByTestId('brand-icon')).toBeVisible({ timeout: 40_000 });
      await expect(other).toHaveTitle('Acme Machining');
      expect(await other.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--text').trim())).toBe('#33ff66');
      await expect(other.getByTestId('brand-edit')).toHaveCount(0); // View mode: no Edit
      expect(blocked).toEqual([]);
    });

    test('custom colours', async ({ page, isMobile }) => {
      test.skip(isMobile, 'desktop');
      await openApp(page, target.url());
      await page.getByTestId('brand').hover();
      await page.getByTestId('brand-edit').click();
      await page.getByTestId('theme-custom').click();
      await page.getByTestId('theme-colour-accent').evaluate((i: HTMLInputElement) => {
        i.value = '#00aa55';
        i.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).toBe('#00aa55');
      await page.getByTestId('theme-mono').click();
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())).toBe('#ffffff');
    });
  });
}
