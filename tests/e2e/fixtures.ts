import { test as base, expect, type Browser, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const SINGLE_FILE_URL = 'file://' + resolve(root, 'dist-single/cad-share-viewer.html');
export const STEP_FILE = resolve(root, 'test-files/cube_hole_AP214IS.step');

/** Both build outputs, tested with the same steps. */
export const targets = [
  { name: 'hosted', url: (query = '') => `/${query}` },
  { name: 'single-file', url: (query = '') => `${SINGLE_FILE_URL}${query}` },
] as const;

type Fixtures = {
  /** Requests to any host other than the app's own, which were blocked. */
  blocked: string[];
  /** Console errors, page errors and CSP violations. */
  problems: string[];
};

export const test = base.extend<Fixtures>({
  blocked: async ({ context }, use) => {
    const blocked: string[] = [];
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const own = url.protocol === 'file:' || url.protocol === 'data:' || url.protocol === 'blob:' || url.host === '127.0.0.1:4173';
      if (own) return route.continue();
      blocked.push(url.href);
      return route.abort('blockedbyclient');
    });
    await use(blocked);
  },
  problems: async ({ page }, use) => {
    const problems: string[] = [];
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => {
        console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`);
      });
    });
    page.on('console', (m) => {
      if (m.type() === 'error') problems.push(m.text());
    });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    await use(problems);
  },
});

export { expect };

export async function openApp(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.locator('html[data-ready="true"]').waitFor({ timeout: 20_000 });
}

export interface CamState {
  pos: number[];
  target: number[];
  /** Unit vector from the target to the camera. */
  dir: number[];
  /** Visible height at the target, mm: zooming in makes it smaller in both projections. */
  dist: number;
  ortho: boolean;
}

export function camera(page: Page): Promise<CamState> {
  return page.evaluate(() => {
    const v = (globalThis as any).__csvViewer;
    const cam = v.camera;
    const t = v.controls.target;
    const d = cam.position.distanceTo(t);
    const dir = cam.position.clone().sub(t).normalize().toArray();
    const dist = cam.isOrthographicCamera
      ? (cam.top - cam.bottom) / cam.zoom
      : 2 * d * Math.tan((cam.fov * Math.PI) / 360);
    return { pos: cam.position.toArray(), target: t.toArray(), dir, dist, ortho: !!cam.isOrthographicCamera };
  });
}

export async function canvasCenter(page: Page): Promise<{ x: number; y: number }> {
  const box = (await page.getByTestId('viewer').boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 3 };
}

/** Wait until orbit damping settles. */
export async function settle(page: Page): Promise<void> {
  let last = '';
  for (let i = 0; i < 40; i++) {
    const now = JSON.stringify(await camera(page));
    if (now === last) return;
    last = now;
    await page.waitForTimeout(60);
  }
}

export const sameDir = (a: CamState, b: CamState, tol = 1e-3) => a.dir.every((v, i) => Math.abs(v - b.dir[i]) < tol);

export const TEST_FILES = resolve(root, 'test-files');

/** Expected values for a corpus file (test-files/expected/<name>.json). */
export function expected(name: string): { units: 'mm' | 'in'; brepFaces: number; bboxMm: { size: number[] } } {
  return JSON.parse(readFileSync(resolve(TEST_FILES, 'expected', name.replace(/\.step$/, '.json')), 'utf8'));
}

/** Wait until a file item shows its result (loaded or failed). */
export async function waitForFile(page: Page, index = 0, timeout = 30_000): Promise<void> {
  await page
    .getByTestId('file-item')
    .nth(index)
    .locator('[data-testid=file-detected], [data-testid=file-error], .warn')
    .first()
    .waitFor({ timeout });
}

export interface LongTask {
  ms: number;
  /** Time the task spent waiting on the GPU process (software GPU readback in headless Chrome). */
  gpuWaitMs: number;
  /** ms − gpuWaitMs: the main-thread work that belongs to the app. */
  ownMs: number;
  /** The biggest events inside the task, for diagnosing a failure. */
  top: string[];
}

/**
 * Run `steps` under a Chrome trace and return main-thread tasks over 50 ms of the app's own work.
 *
 * Why not the Long Tasks API here: headless Chrome renders WebGL in software and reads every
 * frame back into its compositor (GLES2::ReadPixels), which shows up as 60–120 ms main-thread
 * tasks that don't exist on a device with a GPU. The trace lets us subtract that GPU wait and
 * still catch any JavaScript, layout or style work over the limit. Chromium only.
 */
export async function appLongTasks(browser: Browser, page: Page, steps: () => Promise<void>, limitMs = 50): Promise<LongTask[]> {
  await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'gpu', 'v8', 'disabled-by-default-v8.gc', 'blink', 'toplevel'] });
  await steps();
  const buf = await browser.stopTracing();
  type Ev = { name: string; ph: string; ts: number; dur?: number; pid: number; tid: number; args?: { name?: string } };
  const events: Ev[] = JSON.parse(buf.toString()).traceEvents;
  const mainThreads = new Set(
    events.filter((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain').map((e) => `${e.pid}:${e.tid}`),
  );
  const onMain = (e: Ev) => mainThreads.has(`${e.pid}:${e.tid}`) && e.ph === 'X';
  const waits = events.filter((e) => onMain(e) && e.name === 'ImplementationBase::WaitForCmd');
  const out: LongTask[] = [];
  for (const t of events) {
    if (!onMain(t) || t.name !== 'RunTask' || (t.dur ?? 0) <= limitMs * 1000) continue;
    const end = t.ts + t.dur!;
    const gpu = waits
      .filter((w) => w.pid === t.pid && w.tid === t.tid && w.ts >= t.ts && w.ts < end)
      .reduce((a, w) => a + (w.dur ?? 0), 0);
    const ms = t.dur! / 1000;
    const top = events
      .filter((e) => e !== t && e.pid === t.pid && e.tid === t.tid && e.ph === 'X' && e.ts >= t.ts && e.ts < end && (e.dur ?? 0) > 1000)
      .sort((a, b) => (b.dur ?? 0) - (a.dur ?? 0))
      .slice(0, 12)
      .map((e) => `${Math.round((e.dur ?? 0) / 1000)}ms ${e.name}`);
    const task = { ms: Math.round(ms), gpuWaitMs: Math.round(gpu / 1000), ownMs: Math.round(ms - gpu / 1000), top };
    if (task.ownMs > limitMs) out.push(task);
  }
  return out;
}

/**
 * Find a screen point where the viewer picks the wanted kind of item (and surface/curve type).
 * Scans a grid over the 3D view with the viewer's own pick(), as a tap there would.
 */
export async function findPick(
  page: Page,
  want: 'face' | 'edge' | 'vertex',
  type: string | null,
  pointer: 'mouse' | 'touch' = 'mouse',
  step = 5,
): Promise<{ x: number; y: number; id: number } | null> {
  return page.evaluate(
    ([want, type, pointer, step]) => {
      const v = (globalThis as any).__csvViewer;
      const m = v.currentModel();
      const r = v.renderer.domElement.getBoundingClientRect();
      for (let y = r.top + 130; y < r.bottom - 90; y += step) {
        for (let x = r.left + 10; x < r.right - 130; x += step) {
          if (document.elementFromPoint(x, y) !== v.renderer.domElement) continue; // covered by a panel or button
          const p = v.pick(x, y, pointer);
          if (!p || p.kind !== want) continue;
          const t = !m ? null : want === 'face' ? m.brep.faces[p.id].surface.type : want === 'edge' ? m.brep.edges[p.id].curve.type : 'vertex';
          if (!type || t === type) return { x, y, id: p.id };
        }
      }
      return null;
    },
    [want, type, pointer, step] as const,
  );
}

/** Open a STEP file from test-files and wait until it is shown. */
export async function openStep(page: Page, name: string): Promise<void> {
  await page.getByTestId('file-input').setInputFiles(resolve(TEST_FILES, name));
  await waitForFile(page);
  await expect(page.getByTestId('file-detected')).toBeVisible();
  await settle(page);
}
