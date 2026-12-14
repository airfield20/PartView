import { test as base, expect, type Browser, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/** The single-file app as deployed: on a static server, with test-parts/ beside it (site/). */
export const SINGLE_FILE_URL = 'http://127.0.0.1:4174/PortableParts.ppart.html';
export const STEP_FILE = resolve(root, 'test-files/cube_hole_AP214IS.step');

/** Both build outputs, tested with the same steps. */
const ALL_TARGETS = [
  { name: 'hosted', url: (query = '') => `/${query}` },
  { name: 'single-file', url: (query = '') => `${SINGLE_FILE_URL}${query}` },
] as const;

/**
 * The single-file build only (product owner, 2026-12-10: Portable Parts is deployed as one HTML file on
 * a static file server, so the hosted build is not tested). E2E_TARGET=hosted still runs it on request.
 */
export const targets = ALL_TARGETS.filter((t) => t.name.startsWith(process.env.E2E_TARGET || 'single'));

/** Open a built-in test part from the header's (temporary) Test parts dropdown. */
export async function openSample(page: import('@playwright/test').Page, name: string): Promise<void> {
  await page.getByTestId('test-parts-toggle').click();
  await page.getByTestId(`sample-${name}`).click();
}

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
      const own = url.protocol === 'file:' || url.protocol === 'data:' || url.protocol === 'blob:' || url.host === '127.0.0.1:4173' || url.host === '127.0.0.1:4174';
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
  // A view cube click turns the camera for 0.5 s: wait for that first.
  await page.waitForFunction(() => !(globalThis as any).__csvViewer?.animating, undefined, { timeout: 5000 });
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
 * Edges and vertices: aims at each one's projected position (their mouse zones are only a few pixels).
 * Faces: scans a grid over the 3D view. Uses the viewer's own pick(), as a click there would.
 */
export async function findPick(
  page: Page,
  want: 'face' | 'edge' | 'vertex',
  type: string | null,
  pointer: 'mouse' | 'touch' = 'mouse',
  step = 5,
): Promise<{ x: number; y: number; id: number; nx?: number; ny?: number } | null> {
  return page.evaluate(
    ([want, type, pointer, step]) => {
      const v = (globalThis as any).__csvViewer;
      const m = v.currentModel();
      const canvas = v.renderer.domElement;
      const r = canvas.getBoundingClientRect();
      const cam = v.camera;
      cam.updateMatrixWorld();
      const P = cam.position.constructor; // THREE.Vector3
      const screen = (x: number, y: number, z: number) => {
        const p = new P(x, y, z).project(cam);
        return { x: ((p.x + 1) / 2) * r.width + r.left, y: ((1 - p.y) / 2) * r.height + r.top, z: p.z };
      };
      // Not where the result card appears after a first pick (top left), so a second tap can't land on it.
      const underCard = (x: number, y: number) => r.width > 600 && x < r.left + 310 && y < r.top + 330;
      const usable = (x: number, y: number) =>
        x > r.left + 10 && x < r.right - 130 && y > r.top + 130 && y < r.bottom - 90 && !underCard(x, y) && document.elementFromPoint(x, y) === canvas;
      if (m && want === 'vertex') {
        for (const vx of m.brep.vertices) {
          const s = screen(vx.point[0], vx.point[1], vx.point[2]);
          if (!usable(s.x, s.y)) continue;
          const p = v.pick(s.x, s.y, pointer);
          if (p && p.kind === 'vertex' && p.id === vx.id) return { x: s.x, y: s.y, id: vx.id };
        }
        return null;
      }
      if (m && want === 'edge') {
        const segsOf = new Map<number, number[]>();
        m.edgeOfSegment.forEach((id: number, i: number) => (segsOf.get(id) ?? segsOf.set(id, []).get(id)!).push(i));
        for (const e of m.brep.edges) {
          if (e.seam || (type && e.curve.type !== type)) continue;
          const segs = segsOf.get(e.id);
          if (!segs) continue;
          const i = segs[Math.floor(segs.length / 2)];
          const E = m.edges;
          const a = screen(E[i * 6], E[i * 6 + 1], E[i * 6 + 2]);
          const b = screen(E[i * 6 + 3], E[i * 6 + 4], E[i * 6 + 5]);
          const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
          const len = Math.hypot(b.x - a.x, b.y - a.y);
          if (!usable(x, y) || len < 1) continue;
          const p = v.pick(x, y, pointer);
          if (p && p.kind === 'edge' && p.id === e.id) return { x, y, id: e.id, nx: -(b.y - a.y) / len, ny: (b.x - a.x) / len };
        }
        return null;
      }
      for (let y = r.top + 130; y < r.bottom - 90; y += step) {
        for (let x = r.left + 10; x < r.right - 130; x += step) {
          if (document.elementFromPoint(x, y) !== canvas) continue; // covered by a panel or button
          const p = v.pick(x, y, pointer);
          if (!p || p.kind !== want) continue;
          const t = !m ? null : m.brep.faces[p.id].surface.type;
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
