/**
 * Loading times of the website's pages, on desktop and on a throttled phone (owner, 2026-12-15).
 *   node tools/load-times.mjs                      # site/ on a local server (npm run build:single first)
 *   node tools/load-times.mjs https://portable.parts
 * Phone: "slow 4G" as Lighthouse uses it (150 ms round trip, 1.6 Mbps down, 750 kbps up) with a CPU
 * 4× slower. Reports first contentful paint, largest contentful paint, the load event, and bytes
 * transferred. A local server doesn't compress (Cloudflare does), so local byte counts run high.
 */
import { chromium, devices } from '@playwright/test';
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

const live = process.argv[2];
const PORT = 4179;
const server = live ? null : spawn('node', ['scripts/serve-static.mjs', 'site', String(PORT)], { stdio: 'ignore' });
if (server) await wait(600);
const base = live ?? `http://127.0.0.1:${PORT}`;
const PAGES = [
  ['Home', '/'],
  ['STEP viewer', live ? '/step-viewer' : '/step-viewer.html'],
  ['Cloud', live ? '/cloud' : '/cloud.html'],
  ['Open source', live ? '/open-source' : '/open-source.html'],
  ['App (13 MB, offline viewer inside)', live ? '/PortableParts.ppart' : '/PortableParts.ppart.html'],
];
const PROFILES = [
  ['Desktop', { viewport: { width: 1440, height: 900 } }, null],
  ['Phone, slow 4G', devices['Pixel 7'], { latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8, cpu: 4 }],
];

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const rows = [];
for (const [profile, opts, throttle] of PROFILES) {
  for (const [name, path] of PAGES) {
    const ctx = await browser.newContext({ ...opts });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (throttle) {
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: throttle.latency, downloadThroughput: throttle.downloadThroughput, uploadThroughput: throttle.uploadThroughput });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle.cpu });
    }
    let bytes = 0;
    cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength));
    await page.addInitScript(() => {
      globalThis.__lcp = 0;
      new PerformanceObserver((l) => { for (const e of l.getEntries()) globalThis.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    });
    await page.goto(base + path, { waitUntil: 'load', timeout: 180_000 });
    await wait(1500);
    const m = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0;
      return { fcp, lcp: globalThis.__lcp, load: nav.loadEventEnd };
    });
    rows.push({ profile, name, ...m, bytes });
    await ctx.close();
  }
}
await browser.close();
server?.kill();

const s = (ms) => (ms / 1000).toFixed(2) + ' s';
console.log(`Loading times, ${base}`);
console.log('| Page | Profile | First paint | Largest paint | Loaded | Transferred |');
console.log('|---|---|---|---|---|---|');
for (const r of rows) console.log(`| ${r.name} | ${r.profile} | ${s(r.fcp)} | ${s(r.lcp)} | ${s(r.load)} | ${(r.bytes / 1e6).toFixed(2)} MB |`);
