# CAD Share Viewer — Implementation report

Newest milestone first. Each milestone adds a section and keeps the earlier ones.

---

## M1 — Walking skeleton

### Summary

| | |
|---|---|
| Milestone | M1 — Walking skeleton |
| Date | 2026-12-09 |
| Deployed URL | Not yet deployed: the repo has not been pushed to GitHub. `.github/workflows/ci.yml` deploys `dist/` to GitHub Pages on every push to `main`. |
| Single-file build | `dist-single/cad-share-viewer.html` (≈532 KB), uploaded by CI as the `cad-share-viewer-single-file` artifact |
| Package format version | None yet (codec arrives in M5); manifest shape in store is `v: 1` |
| Stack | Vite 7, TypeScript 5.9 (strict), Preact 10, three.js 0.180, Vitest 3, Playwright 1.63 |

M0 (spikes) produces decisions, not an app, and its decision record has not been written yet. M1 was built without it. Nothing in M1 depends on the M0 decisions.

### What M1 contains

| Seam | File(s) | M1 state |
|---|---|---|
| boot | `src/boot/boot.ts` | `detectSource()` finds a package in the `#fragment` or the `<script id="pkg">` block. `openPackage(bytes)` is the single entry point and reports "arrives in M5". `openFiles()` adds dropped or picked files. |
| store | `src/store/*` | Serializable state: manifest (the shareable slice), loaded files, selection, view, session units, mode, tasks, notices. A pure reducer plus a subscribable store and a `useStore` hook. File bytes are kept in a side map in memory only. |
| importers | `src/importers/*` | `Importer { type, priority, canHandle(name, head), load(file, name, ctx) }` in a priority-ordered registry. One catch-all stub importer (`file`). |
| worker message layer | `src/workers/protocol.ts` | Typed `WorkerClient.call(op, payload, {onProgress, signal})` / `serve(handlers)`. It handles progress (throttled, final event always sent), errors and cancellation. The stub importer's worker (`file.worker.ts`) reads files in 1 MiB chunks, fingerprints them (FNV-1a), and sniffs their type. |
| viewer | `src/viewer/viewer.ts` | three.js scene, Z-up, demo 50 mm box with edge outlines, grid and axis triad. OrbitControls (mouse and touch), Fit, Iso view, `pick(x, y)` (raycast on the box), `addOverlay()`, render on demand, WebGL2 check, context-loss message. |
| ui | `src/ui/*` | Top bar with document title and the units badge. Files panel (bottom sheet on phones). Toolbar (Open files / Fit / Iso, 48 px targets). Drop zone, notices, the app-wide loading card (stage, progress bar, cancel), and the perf badge. |
| perf | `src/perf/longTasks.ts` | Flags main-thread tasks over 50 ms with the Long Tasks API, or a heartbeat fallback in Firefox and Safari. On in dev builds, or with `?perf`. |
| build | `vite.config.ts`, `scripts/*.mjs` | One source, two outputs. In single mode, workers are rewritten to Blob-URL inline workers. `finalize-single.mjs` inlines JS and CSS and pins them in the CSP by sha256. `check-external-urls.mjs` fails the build on any external URL. |
| CSP | `index.html` | `default-src 'self'`, `worker-src 'self' blob:`, `connect-src 'self' https: blob: data:`, `'wasm-unsafe-eval'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`. |

QA aids: `?slow` slows the stub importer so the loading animation is visible on small files. `?perf` shows the long-task badge.

### Implemented (spec requirement IDs)

| ID | Status | Notes |
|---|---|---|
| F-1 STEP load | Not started | M2. M1 accepts any file and recognizes STEP by its header only. |
| F-2 … F-8 | Not started | M9, M13 |
| V-1 Orbit / pan / zoom, mouse and touch | **Done** | One-finger orbit, two-finger pan and pinch, mouse left/right/wheel; zoom to cursor |
| V-2 Standard views | Partial | Iso and Fit buttons only; the view cube and front/top/right views come in M2 |
| V-3 Ortho / perspective | Not started | M2 (perspective only in M1) |
| V-4 Edge outlines | Partial | Demo box only; STEP edges come in M2 |
| V-5, V-7 | Not started | M12, M8 |
| M-1 … M-10 | Not started | M4 |
| C-*, R-* | Not started | M8, M10 |
| P-1 … P-6 | Not started | M6 |
| Units badge always visible | **Done** | Shows session units (mm) |
| Touch targets ≥ 48 px | **Done** for M1 controls | Checked by e2e on phone emulation |
| Responsiveness: heavy work in workers | **Done** for M1 | File reading and fingerprinting run in a worker |
| Responsiveness: loading animation with stage, progress and cancel | **Done** | Shown for operations over 150 ms |
| Responsiveness: no task over 50 ms | **Done** during interaction | See known issue 1 for startup |
| Privacy: no storage, no third-party requests, CSP | **Done** | Checked by e2e |
| Self-hosted dependencies and URL build check | **Done** | |
| Browser support: WebGL2 message | **Done** | |

### Automated tests

Run on 2026-12-09 in the development container.

| Suite | Result |
|---|---|
| Typecheck (`tsc --noEmit`, strict) | Pass |
| Unit (Vitest): store actions, tasks, importer registry, boot, worker protocol over a real MessageChannel, file sniffing, formatting | **31 passed, 0 failed** |
| No-external-URL build check (`dist`, `dist-single`) | Pass |
| E2E Playwright, Chromium desktop, hosted + single-file from file:// | **14 passed**, 2 skipped (phone-only tests) |
| E2E Playwright, Chromium phone (Pixel 7), hosted + single-file | **18 passed**, 6 skipped (mouse and drop tests) |
| E2E Playwright, Firefox and WebKit | **Not run here.** The container's network blocks Playwright's browser downloads. They are configured in `playwright.config.ts` and run in CI. |
| CI run link | None yet (repo not pushed) |

The e2e suite covers both builds. Every host other than the app's own is blocked. The suite checks:

- the demo box is drawn, with no console errors, CSP violations or outside requests
- mouse orbit, pan and zoom, plus Fit and Iso
- touch orbit and pinch (Chromium CDP)
- a picked file and a dropped file show their name and size
- the loading card follows worker progress, and Cancel works
- a package fragment shows the M5 notice
- no cookies, localStorage, sessionStorage, IndexedDB, Cache Storage or service worker after a session
- no long tasks during the steps (Chromium)
- 48 px touch targets and the bottom sheet

### Manual checklist

The person testing fills this in. Tester and device go in the last column.

| # | Check | Result | Tester / device |
|---|---|---|---|
| 1 | Single-file build opens from file:// on desktop: demo box, no error | Not yet tested | |
| 2 | Mouse: orbit, pan, zoom feel smooth and predictable; Fit and Iso work | Not yet tested | |
| 3 | Drag a file onto the page: drop overlay, then name and size match the OS | Not yet tested | |
| 4 | `?slow`: loading card, rising bar, Cancel works | Not yet tested | |
| 5 | `?perf`: badge stays "No long tasks" while orbiting and adding files | Not yet tested | |
| 6 | Phone (iPhone): opens; one-finger orbit, two-finger pan, pinch-zoom; Open files works | Not yet tested | |
| 7 | Phone (Android): same as 6 | Not yet tested | |
| 8 | Phone: single-file HTML opens from Files / Downloads / mail attachment | Not yet tested | |
| 9 | Readability: units badge and file size legible at arm's length | Not yet tested | |
| 10 | Hosted build on GitHub Pages matches the single-file build | Not yet tested (needs deploy) | |

### Known issues

1. **Startup long tasks (low).** Script evaluation and the first WebGL shader compile take about 60–95 ms each with software rendering. The long-task monitor starts after the first frame, so these aren't counted. The spec's startup target is "app shell interactive under 3 s", which is a separate check. To review in M11 performance work.
2. **Firefox and WebKit e2e not yet run (medium).** They run only once CI exists. Firefox and Safari use the heartbeat fallback for `?perf`, which is less precise than the Long Tasks API.
3. **`__csvViewer` and `__csvPerf` globals (low).** These are exposed for tests. They expose no data beyond the 3D scene. A build flag could hide them in production.
4. **Bundle size (info).** About 530 KB minified (140 KB gzip), mostly three.js, in one chunk. Code splitting comes with the lazy importers in M2 and M9.

### Spec deviations

- The loading animation appears after **150 ms** rather than at exactly 300 ms, so every operation over 300 ms is guaranteed to show it without flicker on quick ones.
- **Fingerprint is FNV-1a 32-bit**, a placeholder for display only. SHA-256 comes with files by URL (M13), where it is required.
- CSP `style-src` uses `'self'` plus a sha256 hash in the single file. No `'unsafe-inline'` is needed, because the app sets styles only through CSSOM.
- **No author/view mode switch yet.** `mode` is in the store and defaults to `author`. The toggle comes in M7/M8.

### Next

M2 — STEP viewing:

- OCCT WASM importer in a worker on the same protocol
- shaded faces with edge outlines, view cube, standard views, ortho/perspective toggle
- readable errors, and units badge from the file
