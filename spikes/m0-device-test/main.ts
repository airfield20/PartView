/**
 * M0 device test page (throwaway spike code). Runs in any browser, from file:// or https:
 *  1. Exact geometry with candidate C (OpenCascade via replicad) in a Blob worker, under a CSP with no 'unsafe-eval'
 *  2. Longest URL fragment this browser keeps
 *  3. Whether a data: iframe can run WASM, workers, WebCrypto and decompression
 *  4. Cross-origin file downloads (files by URL)
 * and collects everything for "Copy results".
 */
import './style.css';
import GeomWorker from './geom.worker.ts?worker&inline';
import probeSource from './datauri-probe.js?raw';
// @ts-expect-error plain JS module
import { score } from '../geometry/compare.mjs';
import cubeStep from '../../test-files/cube_hole_AP214IS.step?raw';
import flangeStep from '../../test-files/flange_mm_AP242.step?raw';
import bracketStep from '../../test-files/bracket_inch_AP214.step?raw';
import shaftStep from '../../test-files/shaft_mm_AP203.step?raw';
import mixedStep from '../../test-files/spike_mixed_mm.step?raw';
import cubeGt from '../../test-files/expected/cube_hole_AP214IS.geom.json';
import flangeGt from '../../test-files/expected/flange_mm_AP242.geom.json';
import bracketGt from '../../test-files/expected/bracket_inch_AP214.geom.json';
import shaftGt from '../../test-files/expected/shaft_mm_AP203.geom.json';
import mixedGt from '../../test-files/expected/spike_mixed_mm.geom.json';

type Face = { type: string; params: Record<string, number[] | number>; area: number; centroid: number[] };
const results: Record<string, unknown> = {};
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: unknown) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
const mark = (ok: boolean | null) => (ok === null ? '<span class="warn">?</span>' : ok ? '<span class="ok">PASS</span>' : '<span class="bad">FAIL</span>');
const f3 = (n: number) => n.toFixed(3);

document.getElementById('app')!.innerHTML = `
  <div class="summary"><h1>M0 device test</h1>
  <div class="row"><button id="copy">Copy results</button><span id="overall" class="muted">Running…</span></div></div>
  <p class="lead">Checks whether this browser can run the parts of CAD Share Viewer that could force a redesign. Everything runs on this device; nothing is uploaded. When it finishes, tap <b>Copy results</b> and paste them back.</p>
  <h2>Environment</h2><div class="card" id="env"></div>
  <h2>1 · Exact geometry (OpenCascade in a worker)</h2>
  <div class="card"><div id="geomInit" class="muted">Starting OpenCascade…</div><div id="geomFeatures"></div><table id="geomTable"></table>
    <div class="row"><label class="filebtn">Measure my own STEP file<input id="pick" type="file" accept=".step,.stp,.STEP,.STP" hidden></label></div>
    <div id="ownResult"></div></div>
  <h2>2 · URL length</h2><div class="card" id="url">Running…</div>
  <h2>3 · data: iframe (embeds)</h2><div class="card" id="datauri">Running…</div>
  <h2>4 · Files by URL</h2><div class="card"><table id="fetchTable"></table>
    <div class="row"><input id="fetchUrl" type="url" placeholder="https://your-site.pages.dev/part.step"><button id="fetchBtn" class="secondary">Test this URL</button></div></div>
  <h2>Raw results</h2><pre id="raw"></pre>`;

// ---------- environment ----------
function env() {
  const gl = (() => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } })();
  const e = {
    userAgent: navigator.userAgent,
    protocol: location.protocol,
    webgl2: gl,
    secureContext: isSecureContext,
    cores: navigator.hardwareConcurrency,
    deviceMemoryGB: (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 'n/a',
    compressionStreams: typeof DecompressionStream !== 'undefined',
    pageBytes: document.documentElement.outerHTML.length,
  };
  results.environment = e;
  $('#env').innerHTML = `<table>${Object.entries(e).map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table>`;
}

// ---------- 1. geometry ----------
const worker = new GeomWorker();
let seq = 0;
const pending = new Map<number, (v: { value?: unknown; error?: string }) => void>();
worker.onmessage = (ev) => pending.get(ev.data.id)?.(ev.data);
const call = <T>(msg: Record<string, unknown>, transfer: Transferable[] = []) =>
  new Promise<T>((res, rej) => {
    const id = ++seq;
    pending.set(id, (d) => (pending.delete(id), d.error ? rej(new Error(d.error)) : res(d.value as T)));
    worker.postMessage({ id, ...msg }, transfer);
  });

const PARTS = [
  { name: 'cube_hole_AP214IS.step', text: cubeStep, gt: cubeGt },
  { name: 'flange_mm_AP242.step', text: flangeStep, gt: flangeGt },
  { name: 'bracket_inch_AP214.step', text: bracketStep, gt: bracketGt },
  { name: 'shaft_mm_AP203.step', text: shaftStep, gt: shaftGt },
  { name: 'spike_mixed_mm.step', text: mixedStep, gt: mixedGt },
];

/** The measurements a machinist would ask for, read from the exact surfaces. */
function features(name: string, faces: Face[]): { label: string; value: string; ok: boolean }[] {
  const cyl = faces.filter((f) => f.type === 'cylinder').map((f) => f.params.radius as number);
  const cones = faces.filter((f) => f.type === 'cone').map((f) => ((f.params.semiAngle as number) * 360) / Math.PI);
  const tori = faces.filter((f) => f.type === 'torus');
  const spheres = faces.filter((f) => f.type === 'sphere').map((f) => f.params.radius as number);
  const near = (a: number, b: number) => Math.abs(a - b) < 5e-4;
  const count = (arr: number[], v: number) => arr.filter((x) => near(x, v)).length;
  switch (name) {
    case 'cube_hole_AP214IS.step':
      return [{ label: 'Through hole', value: `cylinder Ø${f3(cyl[0] * 2)} mm`, ok: near(cyl[0] * 2, 20) }];
    case 'flange_mm_AP242.step':
      return [
        { label: 'Bolt holes', value: `${count(cyl, 4)} × Ø${f3(8)} mm`, ok: count(cyl, 4) === 6 },
        { label: 'Bore', value: `Ø${f3((cyl.find((r) => near(r, 20)) ?? NaN) * 2)} mm`, ok: count(cyl, 20) === 1 },
        { label: 'Countersinks + chamfer', value: `${count(cones, 90)} cones, included angle ${f3(cones[0])}°`, ok: count(cones, 90) === 7 },
      ];
    case 'bracket_inch_AP214.step':
      return [{ label: 'Holes and inside fillet (inch file)', value: `${count(cyl, 3.175)} × R ${f3(3.175)} mm = R ${(3.175 / 25.4).toFixed(4)} in`, ok: count(cyl, 3.175) === 3 }];
    case 'shaft_mm_AP203.step':
      return [
        { label: 'Fillets (tori)', value: tori.map((t) => `R ${f3(t.params.minorRadius as number)}`).join(', ') + ' mm', ok: tori.length === 2 && tori.every((t) => near(t.params.minorRadius as number, 1)) },
        { label: 'Diameters', value: [...new Set(cyl.map((r) => f3(r * 2)))].join(', ') + ' mm', ok: [10, 15, 12.5, 8].every((r) => count(cyl, r) >= 1) },
      ];
    case 'spike_mixed_mm.step':
      return [
        { label: 'Sphere', value: `R ${f3(spheres[0])} mm`, ok: near(spheres[0], 15) },
        { label: 'Torus', value: tori.map((t) => `R ${f3(t.params.majorRadius as number)} / r ${f3(t.params.minorRadius as number)}`).join(', ') + ' mm', ok: tori.length === 1 && near(tori[0].params.majorRadius as number, 20) && near(tori[0].params.minorRadius as number, 4) },
        { label: 'Cylinder tilted 30°', value: `Ø${f3(cyl[0] * 2)} mm`, ok: near(cyl[0], 6) },
      ];
  }
  return [];
}

async function geometry() {
  const enc = new TextEncoder();
  const wasmB64 = document.getElementById('occt-wasm')?.textContent?.trim() ?? '';
  if (!wasmB64) throw new Error('WASM block missing from the page');
  const t0 = performance.now();
  const init = await call<{ decompressMs: number; instantiateMs: number; wasmBytes: number }>({ op: 'start', wasmB64 });
  const initTotal = Math.round(performance.now() - t0);
  results.geometryInit = { ...init, totalMs: initTotal };
  $('#geomInit').innerHTML = `OpenCascade ready in <b>${initTotal} ms</b> (unpack ${init.decompressMs} ms, start ${init.instantiateMs} ms, ${(init.wasmBytes / 1e6).toFixed(1)} MB WASM).`;
  const rows: Record<string, unknown>[] = [];
  let featureHtml = '';
  for (const p of PARTS) {
    const bytes = enc.encode(p.text).buffer;
    const r = await call<{ faces: Face[]; readMs: number; queryMs: number; heapBytes: number }>({ op: 'analyze', bytes }, [bytes]);
    const s = score(p.gt, r.faces);
    const feats = features(p.name, r.faces);
    rows.push({ file: p.name, pass: s.pass && feats.every((f) => f.ok), faces: `${s.faces}/${s.truthFaces}`, typesOk: s.typeOk, maxLengthErrMm: s.maxLengthErrMm, maxAngleErrDeg: s.maxAngleErrDeg, readMs: r.readMs, queryMs: r.queryMs, heapMB: +(r.heapBytes / 1e6).toFixed(0), features: feats });
    featureHtml += feats.map((f) => `<div><span class="muted">${esc(p.name)} · ${esc(f.label)}:</span> <b>${esc(f.value)}</b> ${mark(f.ok)}</div>`).join('');
  }
  results.geometry = rows;
  $('#geomFeatures').innerHTML = `<div class="big">${esc((rows[0].features as { value: string }[])[0].value)}</div>${featureHtml}`;
  $('#geomTable').innerHTML =
    '<tr><th>Part</th><th>Faces</th><th>Worst error</th><th>Time</th><th></th></tr>' +
    rows.map((r) => `<tr><td>${esc(r.file)}</td><td class="num">${r.faces}</td><td class="num">${(r.maxLengthErrMm as number).toExponential(1)} mm · ${(r.maxAngleErrDeg as number).toExponential(1)}°</td><td class="num">${r.readMs} + ${r.queryMs} ms</td><td>${mark(r.pass as boolean)}</td></tr>`).join('');
  return rows.every((r) => r.pass);
}

async function ownFile(file: File) {
  $('#ownResult').innerHTML = '<p class="muted">Reading…</p>';
  try {
    const bytes = await file.arrayBuffer();
    const r = await call<{ faces: Face[]; readMs: number; queryMs: number }>({ op: 'analyze', bytes }, [bytes]);
    const kinds: Record<string, number> = {};
    r.faces.forEach((f) => (kinds[f.type] = (kinds[f.type] ?? 0) + 1));
    const holes = r.faces.filter((f) => f.type === 'cylinder').map((f) => (f.params.radius as number) * 2);
    const uniq = [...new Set(holes.map((d) => f3(d)))].sort((a, b) => +a - +b);
    results.ownFile = { name: file.name, bytes: file.size, faces: r.faces.length, kinds, cylinderDiametersMm: uniq, readMs: r.readMs };
    $('#ownResult').innerHTML = `<p><b>${esc(file.name)}</b>: ${r.faces.length} faces (${Object.entries(kinds).map(([k, v]) => `${v} ${k}`).join(', ')}), read in ${r.readMs} ms.</p>
      <p>Cylinder diameters found (mm): <b>${uniq.join(', ') || 'none'}</b></p><p class="muted">Compare these with your CAD system. Values are exact surface dimensions, not mesh estimates.</p>`;
    renderRaw();
  } catch (e) {
    $('#ownResult').innerHTML = `<p class="bad">${esc((e as Error).message)}</p>`;
  }
}

// ---------- 2. URL length ----------
function urlLength() {
  const sizes = [2_000, 8_000, 32_000, 64_000, 128_000, 256_000, 512_000, 1_000_000, 2_000_000, 4_000_000];
  const base = location.href.split('#')[0];
  const out: { chars: number; replaceState: boolean; assignHash: boolean }[] = [];
  for (const n of sizes) {
    const frag = 'A'.repeat(n);
    let rs = false, ah = false;
    try { history.replaceState(null, '', `${base}#${frag}`); rs = location.hash.length - 1 === n; } catch { rs = false; }
    try { location.hash = frag; ah = location.hash.length - 1 === n; } catch { ah = false; }
    out.push({ chars: n, replaceState: rs, assignHash: ah });
  }
  try { history.replaceState(null, '', base); } catch { /* ignore */ }
  const maxOk = Math.max(0, ...out.filter((o) => o.replaceState && o.assignHash).map((o) => o.chars));
  results.urlLength = { maxFragmentKeptChars: maxOk, detail: out };
  $('#url').innerHTML = `<p>This browser keeps a URL fragment of at least <b>${maxOk.toLocaleString()}</b> characters.</p>
    <table><tr><th>Characters</th><th>replaceState</th><th>location.hash</th></tr>${out.map((o) => `<tr><td class="num">${o.chars.toLocaleString()}</td><td>${mark(o.replaceState)}</td><td>${mark(o.assignHash)}</td></tr>`).join('')}</table>
    <p class="muted">This is the browser's own limit. Mail and chat apps that shorten or rewrite links can be stricter; those are checked once links exist (M5).</p>`;
  return maxOk >= 64_000;
}

// ---------- 3. data: iframe ----------
function dataUriTest(padBytes: number, label: string) {
  return new Promise<Record<string, unknown>>((resolve) => {
    // Built at run time so no literal comment opener ends up inside the page's inline script.
    const [lt, gt] = [60, 62].map((c) => String.fromCharCode(c + (padBytes > 0 ? 0 : 0)));
    const pad = padBytes ? `${lt}!-- ${'x'.repeat(padBytes)} --${gt}` : '';
    const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>${pad}<script>${probeSource}</script></body></html>`;
    const b64 = btoa(unescape(encodeURIComponent(html)));
    const frame = document.createElement('iframe');
    frame.style.cssText = 'width:1px;height:1px;border:0;position:absolute;left:-9999px';
    const t0 = performance.now();
    const done = (r: Record<string, unknown>) => { window.removeEventListener('message', onMsg); frame.remove(); resolve({ label, uriChars: b64.length + 22, ms: Math.round(performance.now() - t0), ...r }); };
    const onMsg = (e: MessageEvent) => { if (e.data?.m0 === 'datauri' && e.source === frame.contentWindow) done({ loaded: true, ...e.data.r }); };
    window.addEventListener('message', onMsg);
    setTimeout(() => done({ loaded: false, note: 'no reply within 10 s (blocked or too large)' }), 10_000);
    frame.src = `data:text/html;base64,${b64}`;
    document.body.appendChild(frame);
  });
}

async function dataUri() {
  const small = await dataUriTest(0, 'small page');
  const big = await dataUriTest(10_000_000, '10 MB page (viewer size)');
  results.dataUriIframe = [small, big];
  const keys = ['loaded', 'wasm', 'blobWorker', 'webCryptoSubtle', 'decompressionStream', 'webgl2', 'isSecureContext', 'origin', 'ms'];
  $('#datauri').innerHTML = `<table><tr><th></th><th>${small.label}</th><th>${big.label}</th></tr>${keys.map((k) => `<tr><th>${k}</th><td>${esc(small[k] ?? '—')}</td><td>${esc(big[k] ?? '—')}</td></tr>`).join('')}</table>
    <p class="muted">Spec M12: data: embeds are worth building only if WASM and workers run there; password packages also need WebCrypto.</p>`;
  return small.loaded === true && small.wasm === true && small.blobWorker === true;
}

// ---------- 4. files by URL ----------
const FETCH_TARGETS = [
  { label: 'raw.githubusercontent.com (file in a GitHub repo)', url: 'https://raw.githubusercontent.com/kovacsv/occt-import-js/main/test/testfiles/simple-basic-cube/cube.stp' },
  { label: 'GitHub Pages (threejs.org)', url: 'https://threejs.org/examples/models/stl/ascii/slotted_disk.stl' },
];
const fetchRows: Record<string, unknown>[] = [];
async function fetchTest(label: string, url: string) {
  const t0 = performance.now();
  let row: Record<string, unknown>;
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'no-store' });
    const buf = await res.arrayBuffer();
    row = { label, url, ok: res.ok, status: res.status, bytes: buf.byteLength, ms: Math.round(performance.now() - t0), acao: res.headers.get('access-control-allow-origin') };
  } catch (e) {
    row = { label, url, ok: false, error: `${(e as Error).name}: ${(e as Error).message} (usually CORS: the host doesn't send Access-Control-Allow-Origin)`, ms: Math.round(performance.now() - t0) };
  }
  fetchRows.push(row);
  results.filesByUrl = fetchRows;
  $('#fetchTable').innerHTML = '<tr><th>Host</th><th>Result</th></tr>' + fetchRows.map((r) => `<tr><td>${esc(r.label)}<br><span class="muted">${esc(r.url)}</span></td><td>${mark(r.ok as boolean)} ${r.ok ? `${r.bytes} bytes, ${r.ms} ms` : esc(r.error ?? `HTTP ${r.status}`)}</td></tr>`).join('');
  renderRaw();
  return row.ok as boolean;
}

// ---------- results ----------
function renderRaw() {
  $('#raw').textContent = JSON.stringify(results, null, 1);
}

$('#copy').addEventListener('click', async () => {
  const text = 'M0 device test results\n' + JSON.stringify(results, null, 1);
  try { await navigator.clipboard.writeText(text); $('#copy').textContent = 'Copied'; } catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); $('#copy').textContent = 'Copied';
  }
  setTimeout(() => ($('#copy').textContent = 'Copy results'), 2000);
});
$<HTMLInputElement>('#pick').addEventListener('change', (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) void ownFile(f); });
$('#fetchBtn').addEventListener('click', () => { const u = $<HTMLInputElement>('#fetchUrl').value.trim(); if (u) void fetchTest('Your URL', u); });

(async () => {
  env();
  const verdict: Record<string, boolean | string> = {};
  try { verdict.geometry = await geometry(); } catch (e) { verdict.geometry = `error: ${(e as Error).message}`; $('#geomInit').innerHTML = `<span class="bad">${esc((e as Error).message)}</span>`; }
  renderRaw();
  verdict.urlLength64k = urlLength();
  renderRaw();
  try { verdict.dataUriIframe = await dataUri(); } catch (e) { verdict.dataUriIframe = `error: ${(e as Error).message}`; }
  renderRaw();
  for (const t of FETCH_TARGETS) verdict[`fetch: ${t.label}`] = await fetchTest(t.label, t.url);
  results.verdict = verdict;
  document.documentElement.dataset.done = 'true';
  const allOk = Object.values(verdict).every((v) => v === true);
  $('#overall').innerHTML = allOk ? '<span class="ok">All checks passed</span>' : '<span class="warn">Finished, see results below</span>';
  renderRaw();
})();
