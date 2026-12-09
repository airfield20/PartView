import { test as base, expect, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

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
  dist: number;
}

export function camera(page: Page): Promise<CamState> {
  return page.evaluate(() => {
    const v = (globalThis as any).__csvViewer;
    const pos = v.camera.position.toArray();
    const target = v.controls.target.toArray();
    return { pos, target, dist: v.camera.position.distanceTo(v.controls.target) };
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

export const sameDir = (a: CamState, b: CamState) => {
  const d = (c: CamState) => c.pos.map((p, i) => (p - c.target[i]) / c.dist);
  const da = d(a);
  const db = d(b);
  return da.every((v, i) => Math.abs(v - db[i]) < 1e-3);
};
