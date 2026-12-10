# CAD Share Viewer — Implementation report

Newest milestone first. Each milestone adds a section and keeps the earlier ones.

---

## M3 — Picking and B-rep data (includes the M2 rework from M0)

### Summary

| | |
|---|---|
| Milestone | M3 — Picking and B-rep data |
| Date | 2026-12-09 |
| Deployed URL | Not yet deployed (repo not pushed) |
| Single-file build | `dist-single/cad-share-viewer.html`, **10.5 MB**: OpenCascade WASM (gzip + base64) plus the test parts (278 KB gzip) |
| Hosted build | OpenCascade as `assets/occt-wasm-gz-*.bin` (**7.2 MB**), fetched when the first STEP file opens |
| Geometry library | `replicad-opencascadejs` 1.2.1 (M0 decision); `occt-import-js` removed |

### What M3 adds

| Item | Built |
|---|---|
| **M2 rework** (M0 decision) | One OpenCascade instance does display and measuring. `src/importers/occtExtract.ts` reads the STEP file and, in one pass, produces the display mesh (grouped by B-rep face), every edge as a polyline lying on that mesh, and exact B-rep data. The same code runs in the worker and in Node unit tests. All M1/M2 features and tests kept. |
| Geometry service (`src/geometry/brep.ts`) | Pure data, no WebGL. `Geometry.face(id)`, `edge(id)`, `vertex(id)`, `bbox()`, `facesOfEdge(id)`. |
| Face data | Surface type and exact parameters: plane (point, normal), cylinder (axis, radius), cone (apex, axis, half angle), sphere, torus (ring and tube radii); free-form surfaces by type. Also area, orientation and bounding edges. |
| Edge data | Curve type and parameters: line (ends), circle (centre, axis, radius, arc angle), ellipse; length; the faces on each side; seam flag; end vertices. |
| Vertices and adjacency | Vertex points and the edges meeting at each one; faces ↔ edges ↔ vertices. |
| Exact bounding box | From the B-rep (not the mesh): matches the CAD box to 1×10⁻⁶ mm. |
| Demo box | The startup demo box is a real model with B-rep data (`src/viewer/demoModel.ts`): its edges, corners and faces hover and pick like an imported part's. |
| Drawing | B-rep edges drawn **2 px** wide (screen-space lines), corners as **6 px dots** (QA request). |
| Test parts in the app | Files panel → **Test parts**: all corpus parts and the three bad files, opened with one tap through the normal file path. Packed at build time by `scripts/sample-parts.mjs` (QA request: no unzipping or uploading). |
| Hover preview | With a mouse, the item a click would pick is highlighted light orange, and the cursor becomes a pointer. |
| Picking | A tap or click picks the nearest visible **vertex**, else the nearest visible **edge**, else the **face** under the pointer. Mouse zones are **twice the drawn width** (QA request): 4 px across a 2 px edge, 12 px across a 6 px dot. Touch zones: 44 px (vertex), 32 px (edge). Hidden items are skipped. In narrow faces (fillet bands, countersink rings) an edge wins only when the pointer is clearly nearer to it, so the middle of the band picks the face. Drags orbit and never pick. Escape or a tap on empty space clears. |
| Highlight | Picked face tinted, edge drawn as a thick line, vertex as a dot (orange). |
| Debug panel (temporary) | Headline (e.g. "cylinder, radius 10.000 mm"), detail lines, picked point and raw data. On phones it shows only the headline, with details folded. |

### Implemented (spec requirement IDs, changes since M2)

| ID / item | Status | Notes |
|---|---|---|
| Exact geometry per face and edge (spec: Functional requirements) | **Done** | From the B-rep, never the mesh |
| Picking with snapping (spec: Mobile UX) | **Done** | Loupe on long-press is M11 |
| M-1 … M-10 | Not started | M4 builds on the geometry service |
| V-1 … V-4, F-1, units badge | Done (unchanged) | |
| STEP face colours (M2 extra) | **Regressed** | Not available in this OpenCascade build; see known issues |

### Automated tests

Run on 2026-12-09 (Chrome for Testing 158, software WebGL).

| Suite | Result |
|---|---|
| Typecheck (strict) | Pass |
| Unit (Vitest) | **53 passed**. New: every generated corpus part extracted in Node with the app's code and compared face by face with the OpenCascade ground truth (types and parameters within 10⁻³ mm / 10⁻³°, circle radii and line lengths, exact bounding box); cube topology (8 corners, 12 × 50 mm edges, 2 × R10 circles, every edge between 2 faces); circle fit; readable error for a damaged file |
| No-external-URL check | Pass |
| E2E, Chromium desktop + Pixel 7, hosted + single-file | **114 passed, 0 failed, 0 flaky**, 30 skipped by design |
| E2E, Firefox and WebKit | Not run here; configured for CI |

New M3 e2e tests (both builds):

- **Cube:** hole reads "cylinder, radius 10.000 mm"; top face "plane, normal (0.000, 0.000, 1.000)"-style; rim "circle, radius 10.000 mm"; edge "line, length 50.000 mm"; corner coordinates
- **Other parts:**
  - flange countersink "cone, included angle 90.000°", flange holes "cylinder, radius 4.000 mm"
  - shaft fillet "torus, tube radius 1.000 mm"
  - inch bracket "cylinder, radius 3.175 mm"
  - sphere "sphere, radius 15.000 mm"
- **Clearing and dragging:** Escape and a tap on empty space clear; a drag never picks
- **Touch:** taps pick the hole and snap to an edge
- **Responsiveness:** no main-thread task over 50 ms while picking on the 400-hole plate
- **Zones (after QA):** 1.5 px off an edge picks it and 5 px off doesn't; 4 px from a corner picks it, 12 px doesn't; drawn widths are 2 px and 6 px
- **Hover:** the pointer cursor and hover highlight over an edge, nothing over the background
- **Test parts:** every test part opens from the list with the expected face count; bad files show their messages

Load time for the 1.6 MB plate: 6.9–9.5 s here (tests in parallel, software rendering), about 1 s more than M2 because exact B-rep data is now extracted too.

### Manual checklist

| # | Check | Result | Tester / device |
|---|---|---|---|
| 0b | M3 second build: QA "hovering an edge doesn't light up or click" | **Failed → fixed**: the startup demo box had no B-rep data, so its edges and corners weren't pickable. The demo box is now a real model (6 faces, 12 edges, 8 corners) and picks like a part. | User / desktop, 2026-12-09 |
| 0 | M3 first build: QA feedback "edges and vertices aren't clickable; parts must be inside the HTML" | **Failed → changed**: 2× thicker edges, visible corner dots, mouse zones 2× drawn width, hover preview, Test parts list | User / desktop, 2026-12-09 |
| 1 | Desktop: open `cube_hole_AP214IS.step`, click the hole → "cylinder, radius 10.000 mm"; click the top face → normal (0, 0, 1) | Not yet tested | |
| 2 | Desktop: click edges and corners of each test part; the highlight matches what you clicked | Not yet tested | |
| 3 | Flange countersink → 90.000°; shaft fillet → tube radius 1.000 mm; bracket fillet → 3.175 mm | Not yet tested | |
| 4 | Phone: tap the hole, an edge, a corner, a countersink; picks feel forgiving but accurate | Not yet tested | |
| 5 | Phone: orbit and pinch never pick by accident | Not yet tested | |
| 6 | Your own STEP parts: tap holes and faces; values match your CAD | Not yet tested | |
| 7 | All M2 checks still hold (rendering, view cube, units badge, bad-file messages) | Not yet tested | |

### Known issues

1. **Load time on phones (high, carried from M2).** The plate takes 6.9–9.5 s here. M11 performance work.
2. **Debug panel shows mm only (low).** The session mm/inch switch arrives with measurements in M4.
3. **Edge identity by geometry (low).** This build has no OpenCascade shape map, so shared edges are matched by their exact end and middle points. Two distinct edges with identical geometry would merge, which doesn't happen in valid solids.
4. **Narrow mouse zones (by request).** Edge zones are 4 px wide with a mouse. The multiplier is one constant (`SNAP_PX` in `src/viewer/viewer.ts`).
5. **Embind patch is version-specific (medium).** It patches `replicad-opencascadejs` 1.2.1 glue for the CSP, and the build fails loudly if an upgrade changes it.
6. **Test parts ship in every build (low).** They add about 300 KB. They should go behind a build flag before release.
7. **STEP colours come from the app's own parser (medium).** The replicad build has no colour-aware reader, so the worker reads STYLED_ITEM colours itself and matches them to faces by shell order, checked against surface types. 37 of 38 real coloured files match OpenCascade XCAF face by face. The miss is a Pro/E file whose body colour is the predefined `red`: OpenCascade drops it, the app shows it. Assemblies with transformed instances whose face order can't be verified fall back to one colour, or to no colour.
8. **Smooth mode keeps edges pickable (by design).** Smooth only hides the lines; tapping where an edge is still picks it.
9. **One active file (by request).** Opening a file or a Test part replaces the current one; closing it shows the demo box. Multi-file work (M9 prints) will need this revisited.

### Added after QA

- STEP colours render (front-side style, sRGB). A **Display** menu under the view cube switches Edges (Lines/Smooth), Colour (Colour/No colour) and Style (Solid/Wireframe); the Colour row says when a file has no colours.
- One active file at a time; extra files dropped together are ignored with a notice.
- Test parts added: Coloured block (AP214) and Two bodies (AP242).

### Spec deviations

- The debug panel is temporary, as the plan says. It isn't localized to units and will be replaced by M4's result cards.
- Snap radii (10/7 px mouse, 22/16 px touch) and the narrow-face rule are app choices; the spec only asks for "a forgiving radius".

### Next

M4 — Measurement tools:

- tools registry
- M-1 hole, M-2 face to face, M-3 edge, M-4 point to point, then M-5 to M-10
- one-tap hole diameter, 3D dimension lines, a large result card, and the mm/inch switch with decimals

---

## M0 — Spikes (done after M1 and M2)

### Summary

| | |
|---|---|
| Milestone | M0 — Spikes (decisions only, throwaway code in `spikes/`) |
| Date | 2026-12-09 |
| Decision record | [`docs/decisions/M0-decision-record.md`](decisions/M0-decision-record.md) |
| Device test page | `npm run build:m0` → `dist-m0/m0-device-test.html` (9.9 MB, works from file://) |

M0 should have come first, because it tests the riskiest assumption: that the model can be measured exactly in the browser. It was run after M1 and M2. Its outcome changes M2, which needs reworking before M3 (see Next).

### Results

| Spike | Result |
|---|---|
| Exact geometry | **Decided: OpenCascade via `replicad-opencascadejs`.** 62 of 62 files pass (55 real-world exports from CATIA V5, Creo/Pro-E, NX/UG, I-DEAS, CoCreate, Inventor, SolidWorks, plus 7 generated): 4,592 faces, worst error 7.4×10⁻⁷ mm / 3.7×10⁻⁵°. In desktop Chrome from file://: cube hole Ø20.000 mm, flange 6 × Ø8.000 mm, countersinks 90.000°, bracket R 0.1250 in, shaft fillets R 1.000 mm. OpenCascade ready in 0.66 s. |
| Compression | **Decided: Brotli** (29.6 % shorter links than deflate on 66 real files); STEP minify dropped (≈2 %). |
| Local 10 MB HTML from file:// | Desktop Chrome and **Android Chrome pass** (ready in 0.86 s, all geometry PASS, 105 MB heap); iOS **pending** |
| URL length | Desktop and Android Chrome ≥ 4,000,000 characters; iOS **pending** |
| Data URI embed | **Not viable**: 10 MB data: page doesn't load; no WebCrypto. Drop from M12. |
| Files by URL | raw.githubusercontent.com and **GitHub Pages pass** (Android); Cloudflare Pages **pending** |

### Manual checklist

| # | Check | Result | Tester / device |
|---|---|---|---|
| 1 | Open `m0-device-test.html` on desktop: all sections finish; geometry all PASS | Not yet tested | |
| 2 | Same on iPhone (open from Files, and from a Mail attachment) | Not yet tested | |
| 3 | Same on Android (from Downloads, and from Gmail) | **Passed** from the file app (content: URL); Gmail not reported | User / Android 10, Chrome 158, 2026-12-09 |
| 4 | "Measure my own STEP file" with 3+ of your own parts: diameters match your CAD | Not yet tested | |
| 5 | Section 4: GitHub Pages row; paste a Cloudflare Pages file URL | GitHub Pages **passed**; Cloudflare not yet tested | User / Android |
| 6 | Copy results from each device and send them back | Android received; desktop and iPhone not yet | |

### Next

**M2 rework:** replace occt-import-js with the replicad OpenCascade build for display, so one WASM serves display and measuring. Then M3 (picking and B-rep data). **Done in M3.**

---

## M2 — STEP viewing

### Summary

| | |
|---|---|
| Milestone | M2 — STEP viewing |
| Date | 2026-12-09 |
| Deployed URL | Not yet deployed (repo not pushed); CI deploys `dist/` to GitHub Pages from `main` |
| Single-file build | `dist-single/cad-share-viewer.html`, **10.5 MB** (app ≈ 0.6 MB + OpenCascade WASM 7.6 MB as base64) |
| Hosted build | WASM is a separate file (`assets/occt-import-js-*.wasm`, 7.6 MB, 3.1 MB gzip), fetched only when the first STEP file is opened |
| Package format version | None yet (M5) |
| New dependency | occt-import-js 0.0.23 (OpenCascade 8 → WASM, LGPL-2.1) |

M0 (spikes) is still open. M2 uses occt-import-js for display meshes, as the spec names it. The exact-geometry library for measuring (M3) still needs the M0 decision.

### What M2 adds

| Plan item | Built |
|---|---|
| STEP importer (OCCT WASM in a worker), registered in importers | `src/importers/stepImporter.ts` + `src/workers/step.worker.ts`. Priority 10 over the catch-all. Handles `.step`/`.stp`, or any file with the `ISO-10303-21` header. Stages: Reading → Starting importer (first file only) → Importing model → Building view. Cancel terminates the worker (the OCCT call is one synchronous WASM call) and the next file starts a fresh worker. Mesh buffers are transferred, not copied. |
| Shaded faces with edge outlines | Triangles grouped by B-rep face (`faceFirstTri`/`faceTriCount`, kept for M3 picking). Per-face STEP colors when present. Edges are **B-rep face boundaries** computed in the worker: triangle edges shared by two different faces, after welding duplicated vertices. Seams inside one face aren't drawn. |
| View cube, standard views | CSS 3D view cube made of 6 buttons (Front/Back/Left/Right/Top/Bottom), turning with the camera. It works with mouse, touch and keyboard, with no second WebGL context. The Iso button gives the home view. |
| Ortho/perspective toggle | Toolbar button. **Ortho is the default** (spec V-3). Switching keeps the view direction and the apparent size. |
| Fit to view | Frames the part's bounding sphere in either projection. Grid and axis triad scale to the part. |
| Progress bar and readable errors | Empty file, non-STEP file (checked before the importer loads), damaged or truncated STEP, no geometry, out of memory. Each error shows in the file list, plus a notice that closes after 8 s. |
| Units from the STEP file, units badge | `detectStepUnits()` reads the unit that `GLOBAL_UNIT_ASSIGNED_CONTEXT` points at (mm, cm, m, µm, in, ft). Geometry is always converted to mm. The badge shows **in** for inch/foot files and **mm** otherwise. Its tooltip names the file's own units. |

Other changes:

- Corpus generator `tools/make_m2_corpus.py` (OpenCascade via cadquery-ocp). It writes 4 good parts and 3 bad files, plus expected-value JSON for every part.
- Worker protocol: transferables, terminate-on-cancel, and stage changes are never dropped by progress throttling.
- `useStore` bug fix: selectors that depend on props or other hook values now update immediately.

### Implemented (spec requirement IDs, changes since M1)

| ID | Status | Notes |
|---|---|---|
| F-1 STEP AP203/AP214/AP242, single parts | **Done** | AP203, AP214IS, AP242DIS corpus files all load. Multi-body or assembly files load flattened, untested on a real assembly. |
| F-6 IGES, BREP | Not started | Same library supports them; not wired |
| V-1 Orbit / pan / zoom | **Done** | Unchanged from M1, now with models; zoom to cursor in both projections |
| V-2 View cube / standard views | **Done** | 6 faces + Iso |
| V-3 Ortho / perspective, ortho default | **Done** | |
| V-4 Edge outlines over shaded faces | **Done** | B-rep face boundaries |
| Units badge from the file | **Done** | |
| Readable errors for bad files | **Done** | |
| Responsiveness: progress, stages, cancel | **Done** | |
| Responsiveness: no main-thread task > 50 ms | **Done** in automated tests; see known issue 3 | |
| Performance: 1 MB STEP shown in < 5 s on a mid-range phone | **At risk**: see known issue 1 | |
| Privacy / CSP | **Done** | No `'unsafe-eval'`: see spec deviations |

### Automated tests

Run on 2026-12-09 in the development container (Chrome for Testing 158, software WebGL).

| Suite | Result |
|---|---|
| Typecheck (strict) | Pass |
| Unit (Vitest) | **52 passed, 0 failed**. New: STEP units for every corpus file plus synthetic cm/m/µm/ft; header check; face-boundary edges; mesh merging; face lookup; **OpenCascade import of each corpus part in Node, face count and bounding box against expected JSON**; projection and shown-model store logic; terminate-on-cancel |
| No-external-URL build check | Pass (6 files, both builds) |
| E2E, Chromium desktop + Pixel 7 emulation, hosted + single-file | **84 passed, 0 failed, 0 flaky**, 8 skipped by design |
| E2E, Firefox and WebKit | Not run here (browser downloads blocked); configured for CI |

New M2 e2e tests, on both builds:

- each good corpus file renders, with the expected face count, units badge, title, label and edges, framed in view, with no console/CSP errors or outside requests
- each bad file gives its readable error and leaves the demo box
- all 6 view-cube views by keyboard, plus a pointer click
- ortho default and the toggle
- removing the model returns to the demo and mm
- the 1.6 MB plate shows staged progress, cancels mid-import, and a fresh worker loads the next file
- no main-thread task over 50 ms while importing and viewing (Chrome trace)

Measured load time for `plate_400_holes_mm.step` (1.6 MB, 406 faces, 43k triangles): 6.6–8.4 s here, including first-time WASM start, with tests running in parallel on a shared CPU. Pure OpenCascade time in Node on this machine: 4.4 s.

### Manual checklist

| # | Check | Result | Tester / device |
|---|---|---|---|
| 1 | Desktop, single file: each corpus STEP file renders and looks right (cube with hole, bracket with fillet and 2 holes, flange with 6 countersunk holes and chamfer, stepped shaft with groove) | Not yet tested | |
| 2 | Units badge: **in** for `bracket_inch_AP214.step`, **mm** for the others; tooltip names the file's units | Not yet tested | |
| 3 | View cube: each face gives the matching view; Iso returns home; the cube turns correctly while orbiting | Not yet tested | |
| 4 | Ortho/Persp toggle: the part keeps its size and angle; ortho looks "flat" (parallel edges stay parallel) | Not yet tested | |
| 5 | Bad files (`bad_*.step`): clear message, app keeps working | Not yet tested | |
| 6 | `plate_400_holes_mm.step`: loading stages visible, Cancel works, time to first view on your desktop | Not yet tested | |
| 7 | A real part from your CAD system (STEP export): renders, edges look right, units badge right, compare with your CAD | Not yet tested | |
| 8 | iPhone and Android: load a corpus part from the single file; orbit/pan/pinch; view cube taps; time the plate | Not yet tested | |
| 9 | M1 items still open: `?perf` badge, Cancel, phones, readability | Not yet tested | |

### Known issues

1. **Load time on phones (high).** The 1.6 MB plate takes about 7 s here. A mid-range phone will be slower, so the spec's "1 MB STEP shown in under 5 s on a phone" is likely missed for parts with hundreds of holes. Time is almost all inside OpenCascade (parse plus tessellation). Coarser display meshes help: 0.005 instead of 0.001 relative chord error halved the time in Node. Options for M11: an adaptive mesh setting, showing the bounding box first (spec), or caching the parsed shape for M3.
2. **Single-file build is 10.5 MB (info).** As the spec predicted. Mostly the OpenCascade WASM.
3. **Headless-CI long-task measurement (medium).** Headless Chrome renders WebGL in software, and every frame readback shows up as a 60–120 ms main-thread task that real GPUs don't have. The e2e freeze check therefore uses a Chrome trace and subtracts GPU-wait time; the in-app `?perf` badge is unchanged and is the check on real devices. Two real freezes found and fixed this way:
   - first-use `toLocaleString`, which loads ICU data (~50 ms)
   - shader recompiles after disposing the demo material (~60 ms)
4. **First model draw (low).** On software WebGL, uploading a large model and compiling its shader can still take one long frame. Chunked GPU upload (spec) is still to do.
5. **No IGES/BREP (low).** F-6 is a Could; the importer supports it but it isn't wired.
6. **Notice timers (low).** A new notice restarts the 8 s timers of the others.
7. **Embind patch (medium).** It's tied to occt-import-js 0.0.23. The build fails loudly if an upgrade changes the patched code.

### Spec deviations

- **No `'unsafe-eval'` in the CSP, so OCCT's Embind glue is patched at build time.** Two functions that build JS from strings (`craftInvokerFunction`, `__emval_get_method_caller`) are replaced with closures that do the same calls (`vite.config.ts`, `occtWithoutEval`). The alternative was loosening the spec's CSP.
- The units badge shows only mm or in. cm, m and µm files display as mm, and foot files as in. The file's own unit appears in the tooltip and the file list.
- Edges are B-rep face boundaries from the mesh, not exact B-rep curves (M3 adds exact edges for picking).
- The STEP importer runs `?slow`-free; `?slow` still slows the catch-all importer for non-STEP files.

### Next

M3 — Picking and B-rep data:

- exact surface type and parameters per face, and curve type per edge, from the M0 geometry decision
- tap to pick faces, edges and vertices, with snapping and highlight
- a debug panel showing the picked item's data ("cylinder, radius 10.000 mm")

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
| 1 | Single-file build opens from file:// on desktop: demo box, no error | **Passed** | User / Chrome or Edge desktop, 2026-12-09 |
| 2 | Mouse: orbit, pan, zoom feel smooth and predictable; Fit and Iso work | **Passed** | User / Chrome or Edge desktop |
| 3 | Drag a file onto the page: drop overlay, then name and size match the OS | **Passed after change**: user asked for the short size only (byte count removed) | User / Chrome or Edge desktop |
| 4 | `?slow`: loading card, rising bar, Cancel works | Partly: card and bar **passed**; Cancel not confirmed | User / Chrome or Edge desktop |
| 5 | `?perf`: badge stays "No long tasks" while orbiting and adding files | Not yet tested | |
| 6 | Phone (iPhone): opens; one-finger orbit, two-finger pan, pinch-zoom; Open files works | Not yet tested | |
| 7 | Phone (Android): same as 6 | Not yet tested | |
| 8 | Phone: single-file HTML opens from Files / Downloads / mail attachment | Not yet tested | |
| 9 | Readability: units badge and file size legible at arm's length | Not yet tested | |
| 10 | Hosted build on GitHub Pages matches the single-file build | Not yet tested (needs deploy) | |

Changes made from M1 QA (commit "M1 QA fixes"): file size shows the short form only; the title is "3D Model Author View - " plus the first 8 characters of the STEP file name, in both the top bar and the browser tab ("Machinist View" in View mode, which arrives in M7).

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
