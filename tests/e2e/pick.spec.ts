/**
 * M3 — Picking and B-rep data (read from the smart-pick card's Details since M4). Both builds; other hosts blocked.
 * Plan test: tap the cube's hole and read "cylinder, radius 10.000 mm"; tap a flat face and read its plane normal.
 */
import { appLongTasks, expect, findPick, openApp, openStep, settle, targets, test } from './fixtures';

const panel = (page: import('@playwright/test').Page) => page.getByTestId('pick-headline');
const highlighted = (page: import('@playwright/test').Page) =>
  page.evaluate(() => !!(globalThis as any).__csvViewer.scene.getObjectByName('pick-highlight'));

for (const target of targets) {
  test.describe(`${target.name} build · picking`, () => {
    test('demo box (first thing users see): edges, corners and faces hover and pick', async ({ page, isMobile }) => {
      await openApp(page, target.url());
      if (!isMobile) {
        const e = (await findPick(page, 'edge', 'line'))!;
        await page.mouse.move(e.x, e.y);
        await expect.poll(() => page.evaluate(() => (globalThis as any).__csvViewer.renderer.domElement.style.cursor)).toBe('pointer');
        await page.mouse.click(e.x, e.y);
        await expect(panel(page)).toHaveText('line, length 50.000 mm');
        const c = (await findPick(page, 'vertex', null))!;
        await page.mouse.click(c.x, c.y);
        await expect(panel(page)).toHaveText(/^vertex \((-?25\.000, ){2}-?25\.000\) mm$/);
        const f = (await findPick(page, 'face', 'plane'))!;
        await page.mouse.click(f.x, f.y);
        await expect(panel(page)).toHaveText(/^plane, normal /);
      } else {
        const e = (await findPick(page, 'edge', 'line', 'touch'))!;
        await page.touchscreen.tap(e.x, e.y);
        await expect(panel(page)).toHaveText('line, length 50.000 mm');
      }
    });

    test('cube: hole, flat face, rim, straight edge and corner', async ({ page, isMobile, problems }) => {
      test.skip(isMobile, 'mouse clicks; touch is covered below');
      await openApp(page, target.url());
      await openStep(page, 'cube_hole_AP214IS.step');

      const hole = await findPick(page, 'face', 'cylinder');
      expect(hole).not.toBeNull();
      await page.mouse.click(hole!.x, hole!.y);
      await expect(panel(page)).toHaveText('cylinder, radius 10.000 mm');
      await expect(page.getByTestId('result-value')).toHaveText('Ø 20.000 mm');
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

    test('perspective: edges running towards the camera pick all along their length (user report)', async ({ page, isMobile }) => {
      test.skip(isMobile, 'mouse');
      await openApp(page, target.url());
      await page.getByTestId('projection-persp').click();
      const box = (await page.getByTestId('viewer').boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -200); // closer: stronger foreshortening
      await settle(page);
      // Every visible edge of the demo box, picked at 20 %, 50 % and 80 % of its length on screen.
      const result = await page.evaluate(() => {
        const v = (globalThis as any).__csvViewer;
        const m = v.currentModel();
        const r = v.renderer.domElement.getBoundingClientRect();
        const P = v.camera.position.constructor;
        const misses: string[] = [];
        let tried = 0;
        for (let i = 0; i < m.edgeOfSegment.length; i++) {
          const a = new P(m.edges[i * 6], m.edges[i * 6 + 1], m.edges[i * 6 + 2]);
          const b = new P(m.edges[i * 6 + 3], m.edges[i * 6 + 4], m.edges[i * 6 + 5]);
          // Visible edges only: both faces beside it can't be facing away. Test the 3D midpoint's own screen spot.
          const mid = a.clone().lerp(b, 0.5).project(v.camera);
          const mx = ((mid.x + 1) / 2) * r.width + r.left, my = ((1 - mid.y) / 2) * r.height + r.top;
          const top = document.elementFromPoint(mx, my);
          if (!top || top.tagName !== 'CANVAS') continue;
          const hidden = (() => {
            v.raycaster.setFromCamera({ x: mid.x, y: mid.y }, v.camera);
            const hit = v.raycaster.intersectObjects(v.facesOnly(), false)[0];
            const pt = a.clone().lerp(b, 0.5);
            return hit && hit.distance < v.raycaster.ray.origin.distanceTo(pt) - 0.5;
          })();
          if (hidden) continue;
          const sa = a.clone().project(v.camera), sb = b.clone().project(v.camera);
          const ax = ((sa.x + 1) / 2) * r.width + r.left, ay = ((1 - sa.y) / 2) * r.height + r.top;
          const bx = ((sb.x + 1) / 2) * r.width + r.left, by = ((1 - sb.y) / 2) * r.height + r.top;
          for (const t of [0.2, 0.5, 0.8]) {
            tried++;
            const p = v.pick(ax + (bx - ax) * t, ay + (by - ay) * t, 'mouse');
            if (!p || p.kind !== 'edge' || p.id !== m.edgeOfSegment[i]) misses.push(`edge ${m.edgeOfSegment[i]} at ${t}: ${p ? p.kind : 'none'}`);
          }
        }
        return { tried, misses };
      });
      expect(result.tried).toBeGreaterThanOrEqual(27); // 9 visible edges × 3 points
      expect(result.misses).toEqual([]);
    });

    test('mouse zones are twice the drawn width: 1.5 px from an edge picks it, 5 px picks the face; same for corners', async ({ page, isMobile }) => {
      test.skip(isMobile, 'mouse');
      await openApp(page, target.url());
      await openStep(page, 'cube_hole_AP214IS.step');
      const e = (await findPick(page, 'edge', 'line'))!;
      const at = (d: number) => page.evaluate(([x, y]) => (globalThis as any).__csvViewer.pick(x, y, 'mouse'), [e.x + e.nx! * d, e.y + e.ny! * d]);
      expect((await at(1.5))?.kind).toBe('edge');
      expect((await at(-1.5))?.kind).toBe('edge');
      expect((await at(5))?.kind).not.toBe('edge');
      expect((await at(-5))?.kind).not.toBe('edge');
      const c = (await findPick(page, 'vertex', null))!;
      const near = await page.evaluate(([x, y]) => (globalThis as any).__csvViewer.pick(x + 4, y, 'mouse'), [c.x, c.y]);
      const far = await page.evaluate(([x, y]) => (globalThis as any).__csvViewer.pick(x + 9, y + 9, 'mouse'), [c.x, c.y]);
      expect(near?.kind).toBe('vertex');
      expect(far?.kind).not.toBe('vertex');
      // The drawn sizes the zones are based on: 2 px edges, 6 px corner dots.
      const drawn = await page.evaluate(() => {
        const v = (globalThis as any).__csvViewer;
        return { edge: v.scene.getObjectByName('step-edges').material.linewidth, dot: v.scene.getObjectByName('step-vertices').material.size };
      });
      expect(drawn).toEqual({ edge: 2, dot: 6 });
    });

    test('hover shows what a click would pick', async ({ page, isMobile }) => {
      test.skip(isMobile, 'mouse');
      await openApp(page, target.url());
      await openStep(page, 'cube_hole_AP214IS.step');
      const cursor = () => page.evaluate(() => (globalThis as any).__csvViewer.renderer.domElement.style.cursor);
      const e = (await findPick(page, 'edge', 'circle'))!;
      await page.mouse.move(e.x, e.y);
      await expect.poll(cursor).toBe('pointer');
      expect(await page.evaluate(() => !!(globalThis as any).__csvViewer.scene.getObjectByName('hover-highlight'))).toBe(true);
      const box = (await page.getByTestId('viewer').boundingBox())!;
      await page.mouse.move(box.x + 40, box.y + box.height - 90);
      await expect.poll(cursor).toBe('');
    });

    test('clear with Escape or a tap on empty space; dragging never picks', async ({ page, isMobile }) => {
      test.skip(isMobile, 'mouse');
      await openApp(page, target.url());
      await openStep(page, 'cube_hole_AP214IS.step');
      const hole = (await findPick(page, 'face', 'cylinder'))!;
      await page.mouse.click(hole.x, hole.y);
      await expect(page.getByTestId('result-card')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('result-card')).toBeHidden();
      await expect.poll(() => highlighted(page)).toBe(false); // the highlight clears in an effect right after render

      await page.mouse.click(hole.x, hole.y);
      await expect(page.getByTestId('result-card')).toBeVisible();
      const box = (await page.getByTestId('viewer').boundingBox())!;
      await page.mouse.click(box.x + 40, box.y + box.height - 90); // empty background (bottom left), clear of panels
      await expect(page.getByTestId('result-card')).toBeHidden();

      // A drag that starts on the hole orbits instead of picking.
      await page.mouse.move(hole.x, hole.y);
      await page.mouse.down();
      await page.mouse.move(hole.x + 60, hole.y + 20, { steps: 8 });
      await page.mouse.up();
      await settle(page);
      await expect(page.getByTestId('result-card')).toBeHidden();
    });

    test('an orbit that starts on the model turns around the point under the pointer; off the model, around the target', async ({ page, isMobile }) => {
      test.skip(isMobile, 'mouse');
      await openApp(page, target.url());
      await openStep(page, 'cube_hole_AP214IS.step');
      await page.evaluate(() => (globalThis as any).__csvViewer.setView('iso'));
      await settle(page);
      const at = (await findPick(page, 'face', 'plane'))!;
      // Where the pivot is on screen now, in page pixels.
      const pivotOnScreen = () =>
        page.evaluate(() => {
          const v = (globalThis as any).__csvViewer;
          const p = v.pivot.clone().project(v.camera);
          const r = v.renderer.domElement.getBoundingClientRect();
          return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
        });
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      expect(await page.evaluate(() => (globalThis as any).__csvViewer.pivot !== null)).toBe(true);
      const before = await pivotOnScreen();
      await page.mouse.move(at.x + 80, at.y + 30, { steps: 10 });
      await page.mouse.up();
      await settle(page);
      const after = await pivotOnScreen();
      expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(1.5);
      expect(Math.hypot(before.x - at.x, before.y - at.y)).toBeLessThan(1.5);

      // Off the model: the orbit target stays where it was.
      const targetNow = () => page.evaluate(() => (globalThis as any).__csvViewer.controls.target.toArray() as number[]);
      const t0 = await targetNow();
      const box = (await page.getByTestId('viewer').boundingBox())!;
      await page.mouse.move(box.x + 40, box.y + box.height - 90);
      await page.mouse.down();
      expect(await page.evaluate(() => (globalThis as any).__csvViewer.pivot)).toBeNull();
      await page.mouse.move(box.x + 120, box.y + box.height - 60, { steps: 10 });
      await page.mouse.up();
      await settle(page);
      const t1 = await targetNow();
      expect(Math.hypot(t1[0] - t0[0], t1[1] - t0[1], t1[2] - t0[2])).toBeLessThan(1e-6);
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
      await openStep(page, 'cube_hole_AP214IS.step');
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
      // Zoom in on the middle, as a user would to work on 8 mm holes in a 400 mm plate.
      const vb = (await page.getByTestId('viewer').boundingBox())!;
      await page.mouse.move(vb.x + vb.width / 2, vb.y + vb.height / 2);
      for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -500);
      await settle(page);
      const pts = [await findPick(page, 'face', 'cylinder', 'mouse', 3), await findPick(page, 'edge', 'circle', 'mouse', 6), await findPick(page, 'face', 'plane', 'mouse', 6)];
      expect(pts.every(Boolean)).toBe(true);
      const long = await appLongTasks(browser, page, async () => {
        for (const p of pts) {
          await page.mouse.click(p!.x, p!.y);
          await expect(page.getByTestId('result-card')).toBeVisible();
        }
        await settle(page);
      });
      expect(long).toEqual([]);
    });
  });
}
