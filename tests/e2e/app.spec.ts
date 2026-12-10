import { camera, canvasCenter, expect, openApp, sameDir, settle, STEP_FILE, targets, test, waitForFile, appLongTasks } from './fixtures';

for (const target of targets) {
  test.describe(`${target.name} build`, () => {
    test('opens with the demo box, the units badge, and no outside requests or errors', async ({ page, blocked, problems }) => {
      await openApp(page, target.url());
      await expect(page.getByTestId('units-badge')).toHaveText('mm');
      await expect(page.getByTestId('doc-title')).toHaveText('3D Model Author View');
      await expect(page).toHaveTitle('3D Model Author View');
      await expect(page.getByTestId('build-info')).toContainText(target.name);
      await expect(page.getByTestId('viewer-canvas')).toBeVisible();

      // The box is really drawn: the view changes when the content is cleared.
      const withBox = await page.getByTestId('viewer').screenshot();
      await page.evaluate(() => (globalThis as any).__csvViewer.clearContent());
      await page.waitForTimeout(100);
      const without = await page.getByTestId('viewer').screenshot();
      expect(withBox.equals(without)).toBe(false);

      expect(blocked).toEqual([]);
      expect(problems).toEqual([]);
    });

    test('orbit, pan and zoom with the mouse; Fit and Iso restore the view', async ({ page, browserName, isMobile }) => {
      test.skip(isMobile, 'mouse gestures are covered by the desktop projects');
      await openApp(page, target.url());
      await settle(page);
      const c = await canvasCenter(page);
      const start = await camera(page);

      // Orbit: left-drag changes the view direction, keeps the target.
      await page.mouse.move(c.x, c.y);
      await page.mouse.down();
      await page.mouse.move(c.x + 160, c.y + 40, { steps: 12 });
      await page.mouse.up();
      await settle(page);
      const orbited = await camera(page);
      expect(sameDir(start, orbited)).toBe(false);
      expect(orbited.target).toEqual(start.target);

      // Pan: right-drag moves the target, keeps the view direction.
      await page.mouse.move(c.x, c.y);
      await page.mouse.down({ button: 'right' });
      await page.mouse.move(c.x + 120, c.y + 60, { steps: 12 });
      await page.mouse.up({ button: 'right' });
      await settle(page);
      const panned = await camera(page);
      expect(panned.target).not.toEqual(orbited.target);
      expect(sameDir(orbited, panned)).toBe(true);

      // Zoom: wheel up moves closer.
      await page.mouse.move(c.x, c.y);
      await page.mouse.wheel(0, -600);
      await settle(page);
      const zoomed = await camera(page);
      expect(zoomed.dist).toBeLessThan(panned.dist * 0.95);

      // A corner sphere on the view cube turns to that corner view.
      await page.getByTestId('view-corner-top-front-right').click();
      await settle(page);
      const corner = await camera(page);
      [1, -1, 1].forEach((v, i) => expect(corner.dir[i]).toBeCloseTo(v / Math.sqrt(3), 3));
      expect(corner.dist).toBeCloseTo(start.dist, 3); // framed to fit, like the start view

      // Fit keeps the direction and restores the framing distance.
      await page.mouse.wheel(0, -600);
      await settle(page);
      await page.getByTestId('fit-view').click();
      await settle(page);
      expect((await camera(page)).dist).toBeCloseTo(start.dist, 3);
      void browserName;
    });

    test('a picked file shows its name and size, read in a worker', async ({ page, problems }) => {
      await openApp(page, target.url());
      await page.getByTestId('file-input').setInputFiles(STEP_FILE);
      const item = page.getByTestId('file-item');
      await expect(item.getByTestId('file-name')).toHaveText('cube_hole_AP214IS.step');
      await expect(item.getByTestId('file-size')).toHaveText('18.6 KB');
      await expect(item.getByText(/bytes/)).toHaveCount(0);
      await waitForFile(page);
      await expect(item.getByTestId('file-detected')).toContainText('STEP model');
      await expect(page.getByTestId('doc-title')).toHaveText('3D Model Author View - cube_hol');
      await expect(page).toHaveTitle('3D Model Author View - cube_hol');
      expect(problems).toEqual([]);
    });

    test('a dropped file shows its name and size', async ({ page, isMobile }) => {
      test.skip(isMobile, 'phones have no drag and drop');
      await openApp(page, target.url());
      const dt = await page.evaluateHandle(() => {
        const d = new DataTransfer();
        d.items.add(new File([new Uint8Array(123456)], 'anything.bin', { type: 'application/octet-stream' }));
        return d;
      });
      await page.dispatchEvent('body', 'dragenter', { dataTransfer: dt });
      await expect(page.getByTestId('dropzone')).toBeVisible();
      await page.dispatchEvent('body', 'drop', { dataTransfer: dt });
      await expect(page.getByTestId('dropzone')).toBeHidden();
      await expect(page.getByTestId('file-name')).toHaveText('anything.bin');
      await expect(page.getByTestId('file-size')).toHaveText('121 KB');
      await expect(page.getByTestId('file-detected')).toContainText('Unrecognized type');
      // Not a STEP file, so the title keeps no file name.
      await expect(page.getByTestId('doc-title')).toHaveText('3D Model Author View');
    });

    test('loading animation follows worker progress and can be cancelled', async ({ page }) => {
      // A non-STEP file goes through the catch-all importer, which ?slow slows down.
      const big = { name: 'print.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(200_000, 7) };
      await openApp(page, target.url('?slow'));
      await page.getByTestId('file-input').setInputFiles(big);
      const loading = page.getByTestId('loading');
      await expect(loading).toBeVisible();
      await expect(page.getByTestId('loading-stage')).toHaveText('Reading');
      const bar = loading.getByRole('progressbar');
      await expect.poll(async () => Number(await bar.getAttribute('aria-valuenow'))).toBeGreaterThan(20);
      await expect(loading).toBeHidden({ timeout: 10_000 });
      await expect(page.getByTestId('file-detected')).toContainText('Unrecognized type');

      // Second file: cancel half-way.
      await page.getByTestId('file-input').setInputFiles(big);
      await expect(loading).toBeVisible();
      await page.getByTestId('loading-cancel').click();
      await expect(loading).toBeHidden();
      // One active file: the second replaced the first, and it was cancelled.
      await expect(page.getByTestId('file-item')).toHaveCount(1);
      await expect(page.getByTestId('file-item')).toContainText('Cancelled');
    });

    test('a damaged package link explains that it can\'t be opened', async ({ page }) => {
      await openApp(page, target.url('#1.AAAA'));
      await expect(page.getByTestId('notice')).toContainText("Couldn't open the shared part");
    });

    test('no browser storage is used during a session', async ({ page, context }) => {
      await openApp(page, target.url());
      await page.getByTestId('file-input').setInputFiles(STEP_FILE);
      await expect(page.getByTestId('file-detected')).toBeVisible();
      const storage = await page.evaluate(async () => {
        const out: Record<string, unknown> = {
          localStorage: (() => {
            try {
              return localStorage.length;
            } catch {
              return 0;
            }
          })(),
          sessionStorage: (() => {
            try {
              return sessionStorage.length;
            } catch {
              return 0;
            }
          })(),
          cookie: document.cookie,
        };
        try {
          out.indexedDB = indexedDB.databases ? (await indexedDB.databases()).length : 0;
        } catch {
          out.indexedDB = 0;
        }
        try {
          out.caches = typeof caches !== 'undefined' ? (await caches.keys()).length : 0;
        } catch {
          out.caches = 0;
        }
        try {
          out.serviceWorkers = navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0;
        } catch {
          out.serviceWorkers = 0;
        }
        return out;
      });
      expect(storage).toEqual({ localStorage: 0, sessionStorage: 0, cookie: '', indexedDB: 0, caches: 0, serviceWorkers: 0 });
      expect(await context.cookies()).toEqual([]);
    });

    test('no main-thread task over 50 ms during the test steps', async ({ page, browser, browserName, isMobile }) => {
      test.skip(browserName !== 'chromium', 'needs Chrome tracing; other engines are checked by hand with ?perf');
      await openApp(page, target.url('?perf'));
      await expect(page.getByTestId('perf-badge')).toBeVisible();
      const long = await appLongTasks(browser, page, async () => {
        await page.getByTestId('file-input').setInputFiles(STEP_FILE);
        await waitForFile(page);
        if (!isMobile) {
          const c = await canvasCenter(page);
          await page.mouse.move(c.x, c.y);
          await page.mouse.down();
          await page.mouse.move(c.x + 200, c.y + 50, { steps: 20 });
          await page.mouse.up();
          await page.mouse.wheel(0, -400);
        }
        await page.getByTestId('fit-view').click();
        await settle(page);
      });
      expect(long).toEqual([]);
    });
  });
}
