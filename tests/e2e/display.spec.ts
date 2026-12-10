/**
 * STEP colours, the Display menu (lines/smooth, colour/none, solid/wireframe) and one active file.
 * Both builds; other hosts blocked.
 */
import { expect, findPick, openApp, openStep, settle, targets, test } from './fixtures';

const scene = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const v = (globalThis as any).__csvViewer;
    const mesh = v.scene.getObjectByName('step-model');
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    return {
      meshVisible: mesh.visible,
      colours: mats.map((m: any) => '#' + m.color.getHexString()),
      edgesVisible: v.scene.getObjectByName('step-edges').visible,
      dotsVisible: v.scene.getObjectByName('step-vertices').visible,
    };
  });

const menu = async (page: import('@playwright/test').Page, key: string, value: string) => {
  if (!(await page.getByTestId('display-panel').isVisible())) await page.getByTestId('display-toggle').click();
  await page.getByTestId(`display-${key}-${value}`).click();
};

for (const target of targets) {
  test.describe(`${target.name} build · colours and display`, () => {
    test('STEP colours show; "No colour" turns them grey and back', async ({ page }) => {
      await openApp(page, target.url());
      await openStep(page, 'colored_block_AP214.step');
      const colours = async () => (await scene(page)).colours.sort();
      // The file's sRGB values: blue body 0.556/0.701/0.854, red top 0.931/0.485/0.485, green hole 0.485/0.854/0.584.
      await expect.poll(colours).toEqual(['#8eb3da', '#7cda95', '#ed7c7c'].sort());
      await menu(page, 'colour', 'none');
      await expect.poll(colours).toEqual(['#9fb2c6']);
      await menu(page, 'colour', 'colour');
      await expect.poll(colours).toHaveLength(3);

      await openStep(page, 'two_bodies_AP242.step');
      await expect.poll(colours).toEqual(['#f9c459', '#c495e1'].sort()); // sRGB values from the file
    });

    test('a file without colours says so in the menu', async ({ page }) => {
      await openApp(page, target.url());
      await openStep(page, 'cube_hole_AP214IS.step');
      await page.getByTestId('display-toggle').click();
      await expect(page.getByTestId('display-panel')).toContainText('This file has no colours.');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('display-panel')).toBeHidden();
    });

    test('Smooth hides edge lines and dots; Lines brings them back', async ({ page }) => {
      await openApp(page, target.url());
      await openStep(page, 'flange_mm_AP242.step');
      await expect.poll(() => scene(page)).toMatchObject({ edgesVisible: true, dotsVisible: true, meshVisible: true });
      await menu(page, 'edges', 'smooth');
      await expect.poll(() => scene(page)).toMatchObject({ edgesVisible: false, dotsVisible: false, meshVisible: true });
      await expect(page.getByTestId('display-edges-smooth')).toHaveAttribute('aria-checked', 'true');
      await menu(page, 'edges', 'lines');
      await expect.poll(() => scene(page)).toMatchObject({ edgesVisible: true, dotsVisible: true });
    });

    test('Wireframe: faces hidden and unpickable, every edge pickable (even hidden ones), settings kept across files', async ({ page, isMobile }) => {
      await openApp(page, target.url());
      await openStep(page, 'cube_hole_AP214IS.step');
      await menu(page, 'edges', 'smooth');
      await menu(page, 'style', 'wireframe');
      await expect.poll(() => scene(page)).toMatchObject({ meshVisible: false, edgesVisible: true, dotsVisible: true });
      await page.keyboard.press('Escape');
      await settle(page);
      const pointer = isMobile ? 'touch' : 'mouse';
      expect(await findPick(page, 'face', null, pointer, 8)).toBeNull();
      // The bottom rim of the hole is behind the part in solid view, but pickable in wireframe.
      const hiddenRim = await page.evaluate((pointer) => {
        const v = (globalThis as any).__csvViewer;
        const m = v.currentModel();
        const rim = m.brep.edges.find((e: any) => e.curve.type === 'circle' && Math.abs(e.curve.center[2]) < 1e-6);
        // Middle of the rim, away from its corner dot.
        const segs = Array.from(m.edgeOfSegment as Uint32Array).flatMap((id, k) => (id === rim.id ? [k] : []));
        const i = segs[Math.floor(segs.length / 2)];
        const cam = v.camera;
        const r = v.renderer.domElement.getBoundingClientRect();
        const p = new cam.position.constructor(
          (m.edges[i * 6] + m.edges[i * 6 + 3]) / 2,
          (m.edges[i * 6 + 1] + m.edges[i * 6 + 4]) / 2,
          (m.edges[i * 6 + 2] + m.edges[i * 6 + 5]) / 2,
        ).project(cam);
        const x = ((p.x + 1) / 2) * r.width + r.left, y = ((1 - p.y) / 2) * r.height + r.top;
        return v.pick(x, y, pointer)?.kind;
      }, pointer);
      expect(hiddenRim).toBe('edge');
      // Settings are kept for the next file.
      await openStep(page, 'shaft_mm_AP203.step');
      await expect.poll(() => scene(page)).toMatchObject({ meshVisible: false, edgesVisible: true });
      await menu(page, 'style', 'solid');
      await settle(page);
      await expect.poll(() => scene(page)).toMatchObject({ meshVisible: true, edgesVisible: false });
    });

    test('one active file: dropping two files opens one and says so', async ({ page, isMobile }) => {
      test.skip(isMobile, 'phones have no drag and drop');
      await openApp(page, target.url());
      await openStep(page, 'flange_mm_AP242.step');
      await page.getByTestId('file-input').setInputFiles([
        { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
        { name: 'part.step', mimeType: 'application/step', buffer: (await import('node:fs')).readFileSync(new URL('../../test-files/cube_hole_AP214IS.step', import.meta.url)) },
      ]);
      await expect(page.getByTestId('notice')).toContainText('One part at a time: opened "part.step" and ignored 1 other file.');
      await expect(page.getByTestId('file-item')).toHaveCount(1);
      await expect(page.getByTestId('file-name')).toHaveText('part.step');
    });
  });
}
