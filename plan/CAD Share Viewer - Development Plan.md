# CAD Share Viewer — Development Plan

2026-12-09

## Approach

The app is built in 14 milestones (M0–M13). Every milestone after the M0 spikes ends with a working build deployed to GitHub Pages that can be opened on a desktop and a phone and checked against a short acceptance list.

Three rules keep later features from forcing rewrites:

- **Seams first.** M1 sets up the module boundaries (package codec, importer registry, document store, tool registry, share channels) even while each holds one trivial implementation. Later milestones add implementations behind those boundaries instead of changing them.

- **Hard paths early.** The two things most likely to force a redesign are tested first: exact B-rep geometry in the browser (M0, M3) and the single-file HTML build that runs from file:// (built in M1, used for real in M7).

- **The package format never breaks.** From M5 on, every shared link and file must keep opening. New data goes in optional manifest fields; a breaking change gets a new format version, and old decoders stay in the app.

## Architecture seams

Each module below gets its interface in the milestone named in "Created". Later milestones only add implementations or optional fields. The code is TypeScript throughout.

| Module    | Owns                                                                                                      | Interface (sketch)                                                                | Created | Extended in                      |
|-----------|-----------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------|---------|----------------------------------|
| boot      | Getting package bytes from the URL fragment, the HTML script block, a dropped file, a file URL, or /embed | openPackage(bytes), the single entry point for every mode                         | M1      | M5, M7, M12                      |
| store     | The open document: manifest, loaded files, selection, view state, the session's display units             | Serializable state object plus actions; the manifest is the shareable slice of it | M1      | Every milestone                  |
| importers | Turning file bytes into displayable content, each in a Web Worker                                         | Importer { type, canHandle(name, bytes), load(bytes) } in a registry              | M1      | M2 (STEP), M9 (PDF, DXF, images) |
| geometry  | Exact B-rep data per face and edge: surface type, parameters, adjacency                                   | face(id), edge(id), bbox(); pure data, no WebGL                                   | M3      | M4                               |
| measure   | Measurement math                                                                                          | Pure functions over geometry data, e.g. holeDiameter(face); unit-tested in Node   | M4      | M8, M10                          |
| viewer    | three.js scene, camera, picking, overlays                                                                 | pick(x, y) → {kind, id, point}, addOverlay(...)                                   | M1      | M2, M3, M4, M8                   |
| tools     | Interactive tools (measure, callout, note, reply, section)                                                | Tool { id, activate(), onPick(hit), result() } in a registry                      | M4      | M8, M10, M12                     |
| codec     | Package container, compression, encryption, base64url                                                     | encode(pkg, opts), decode(bytes, password?); versioned header                     | M5      | M6                               |
| share     | Delivery channels and size tiers                                                                          | Channel { id, fits(size), produce(pkg) } plus one tier config table               | M5      | M7, M12                          |
| ui        | Panels, sheets, dialogs                                                                                   | Components that read store and dispatch actions only                              | M1      | Every milestone                  |

Rules that keep the seams intact:

- measure and codec never import viewer or ui, so they run in unit tests without a browser.

- Features talk to each other only through store; no module reaches into another's internals.

- Workers communicate through one small typed message layer, set up in M1 and reused by every importer.

- Every build produces both outputs from the same source: the hosted site and the single-file HTML template. The template is tested from M1, so M7 only adds package injection.

- Unfinished features hide behind build-time flags, so main always deploys.

<!-- -->

- The main thread never does heavy work. Parsing, compression, encryption, encoding and downloads all run in workers and report progress through the shared message layer, which drives one app-wide loading animation.

## Milestone map

![Milestone map](images/milestone-map.png)

milestone map · 14 milestones in 3 lanes

M0 is throwaway research (dashed). Foundation and Sharing run strictly in order; after M8 adds callouts, the remaining features are independent.

## Foundation milestones (M0–M4)

By the end of M4 the app opens a STEP file on a phone and measures it accurately. Nothing is shareable yet.

> **Schedule change (2026-12-10, product owner):** M7, M8 and M9 are mission critical and come next, then M11 (compared against the UI built so far before starting). M6 (passwords) is expected to be rarely used and moves, with M10, M12 and M13, to after M11. New order: M7 → M8 → M9 → M11 → M6 → M10 → M12 → M13.

### M0 — Spikes (throwaway code, decisions only)

Settle the questions that would change the architecture before writing the real app.

- [ ] Exact geometry: get surface type and parameters per face from a STEP file in the browser. Compare occt-import-js plus a STEP entity reader, @tx-code/occt-js, and a custom opencascade.js build.

- [ ] Compression: deflate vs Brotli on 20+ real parts exported from your CAD system.

- [ ] Local HTML: open a 10 MB single-file page with inlined WASM and a Blob worker from file:// on iOS Safari, Android Chrome and desktop.

- [ ] URL length: the longest fragment that opens on iOS Safari.

- [ ] Data URI embed: does a data: iframe run the viewer (WASM, workers, no WebCrypto)?

<!-- -->

- [ ] Files by URL: confirm the viewer can download a STEP file hosted on GitHub Pages and on Cloudflare Pages from its own, different origin.

**Output:** a decision record with the chosen geometry library and the tier limits. No deployable app.

### M1 — Walking skeleton

The whole pipeline exists end to end, with stub content.

- Repo, Vite build, TypeScript, UI framework, GitHub Actions deploy to GitHub Pages.

- CSP meta tag, a build check that fails on any external URL, and a Playwright test with other hosts blocked.

- Empty versions of every M1 seam: boot, store, importers registry with a worker message layer, viewer, ui.

- Single-file HTML build of the same app, produced by CI.

<!-- -->

- Loading animation driven by worker progress events, plus a dev-build monitor that flags any main-thread task over 50 ms.

**Test the app:** open the site on a phone and desktop, see a demo box, orbit, pan, pinch-zoom; drop any file and see its name and size; open the single-file build from file:// and see the same.

### M2 — STEP viewing

- STEP importer (OCCT WASM in a worker) registered in importers.

- Shaded faces with edge outlines, view cube, standard views, ortho/perspective toggle, fit to view.

- Progress bar and readable errors for bad files.

- Units read from the STEP file and shown in a units badge.

**Test the app:** drop each file in the test corpus; it renders correctly on desktop and phone within the load-time target.

### M3 — Picking and B-rep data

- geometry service built from the M0 decision: surface type and parameters per face, curve type per edge.

- Tap or click picks a face, edge or vertex and highlights it, with edge and vertex snapping.

- Temporary debug panel showing the picked item's raw data.

**Test the app:** tap the cube's hole and read "cylinder, radius 10.000 mm"; tap a flat face and read its plane normal.

### M4 — Measurement tools

- tools registry and the first tools: M-1 hole, M-2 face to face, M-3 edge, M-4 point to point. Then M-5 to M-10 (axis to face, hole to hole, fillet, angle, bounding box, datum).

- Smart pick: one tap on a hole shows its diameter.

- Dimension lines in 3D plus a large result card.

- mm/inch switch for the session, with decimals setting.

**Test the app:** measure every reference part in the corpus. Each result matches its expected value to 0.001 mm, and measure unit tests pass in CI.

## Sharing milestones (M5–M7)

By the end of M7 a designer can send a part to a machinist as a password-protected link or HTML file. This is the first release worth using for real.

### M5 — Package format and links

- codec v1: container, deflate (or Brotli if M0 chose it), base64url, versioned 2-byte header.

- Manifest v1 with files, units and saved camera view. File entries already allow either embedded bytes or a URL plus hash; fields for callouts and replies are reserved but empty.

- boot opens packages from the URL fragment.

- share panel with the tier table: QR, text message, email, Teams/Slack, web page, HTML file, each marked fits or doesn't fit.

- Copy link as rich hyperlink plus plain URL, and copy as Markdown.

- Golden test vectors: fixed packages whose encoded bytes are checked into the repo and must decode identically forever.

**Test the app:** drop the cube STEP, copy the link, paste it into an email to yourself, open it on a phone, and see the same part in the same view and units.

### M6 — Password encryption

- AES-256-GCM with PBKDF2-HMAC-SHA256 (600,000 iterations), salt and IV in the header.

- Password field in the share panel, on by default, can be switched off.

- Password prompt before decoding; clear wrong-password message; strength meter.

- Encryption test vectors added to the golden set.

**Test the app:** a protected link shows only the password prompt; the right password opens the part; a wrong one shows the error; an unprotected link opens directly; every M5 link still opens.

### M7 — HTML export

- Export injects the package into the single-file template from M1: complete app, WASM inlined, workers from Blob URLs.

- Share panel offers the HTML file whenever a link doesn't fit.

- Opening an export shows View mode with an "Open in Author mode" button.

**Test the app:** export a part too big for a link, email the file, open it on iOS, Android and desktop with Wi-Fi off, and measure a hole.

## Feature milestones (M8–M13)

Each of these adds a feature behind the existing seams. After M8, M9 to M13 can be built in any order.

### M8 — Authoring: callouts and notes

- Author mode toggle.

- Callout tool: turn any measurement into a numbered balloon with a note and optional tolerance.

- Free notes pinned to a point on the model.

- Callout list; tapping an item flies the camera there and highlights the geometry.

- Saved views.

- Author-set display units and precision, saved in the manifest; viewers can still switch for their own session.

**Test the app:** add three callouts and a saved view, send a link, open it on a phone, tap each callout and see the right geometry, value and note.

### M9 — Prints

- Importers for PDF (pdf.js), images, then DXF (dxf-viewer), each lazy-loaded with its fonts and maps bundled.

- Prints tab with pan, pinch-zoom and page switching; side-by-side layout on tablets.

- Pins on prints linked to 3D callouts.

- Image downscale option in the share panel.

**Test the app:** a package with a STEP, a two-page PDF and a DXF opens all three; tapping a pin on the PDF jumps to its 3D callout.

### M10 — Machinist replies

- Reply tool in View mode: notes on the model or a print, pinned measurements, replies to a specific callout, a name or initials field.

- Send reply produces a complete package (original plus replies) through the same share panel, encrypted with the original password by default.

- Replies show in a distinct color under the callouts; the designer can answer, and replies stack.

**Test the app:** the machinist replies on the phone and sends a link; the designer opens it on desktop and sees the reply, answers, and sends it back; both rounds remain visible.

### M11 — Shop-floor UX

- Magnifier loupe on long-press, 48 px touch targets, bottom-sheet panels.

- Screen wake lock in View mode, high-contrast dark theme by default on phones.

- Performance work to meet the phone targets (mesh decimation for display, faster first view).

**Test the app:** a full measuring session on a phone with gloves, at arm's length, with the screen staying on.

> **Scope change (2026-12-10, product owner):** no large-model work (no display-mesh decimation, no early bounding-box preview). The screen always shows the real model and only the real model; a longer load is acceptable.

### M12 — Embeds and extras

- /embed route with compact toolbar and an "Open full screen" button; Copy embed code.

- QR code channel.

- Section plane on X/Y/Z or a picked face.

- Data URI embeds, if the M0 spike showed they work.

**Test the app:** paste the embed code into a test blog page on GitHub Pages; the viewer loads in the page, asks for the password if protected, and opens full screen.

### M13 — Files by URL

- Reference any model or print by https URL instead of embedding it; the link then carries only the manifest, callouts, notes and replies.

- Per-file download indicator, hash check with a "file has changed" warning, and clear errors for blocked downloads with a "pick this file from your device" fallback.

- Export an encrypted copy of a file for hosting.

- HTML export can embed referenced files for offline use.

**Test the app:** host the cube STEP and a PDF in a second GitHub Pages repo, reference both, add callouts and send the link. It opens on a phone with a loading indicator per file. Replace the hosted STEP and the viewer shows the changed-file warning.

## Testing and definition of done

A milestone is done only when every check below passes. The AI agent runs the automated checks first, a person then runs the manual ones, and the agent records both in docs/IMPLEMENTED.md (see the spec's Milestone process).

- [ ] Deployed to GitHub Pages from main, plus the single-file build attached to the CI run.

- [ ] Unit tests pass: codec golden vectors, measure reference values, store actions.

- [ ] Playwright end-to-end tests pass in Chromium, Firefox and WebKit, with every host other than the app's own blocked.

- [ ] The milestone's "Test the app" steps pass by hand on an iPhone, an Android phone and a desktop browser.

- [ ] Every link and file from earlier milestones still opens (the regression set grows each milestone).

- [ ] No browser storage used: a test checks that cookies, localStorage, IndexedDB and Cache Storage are all empty after a session.

- [ ] Load-time and memory targets from the spec still met on the reference phone.

<!-- -->

- [ ] The app never freezes: no main-thread task over 50 ms during the test steps, and every operation over 300 ms shows the loading animation.

<!-- -->

- [ ] docs/IMPLEMENTED.md updated: requirement status by spec ID, automated test results, the manual checklist with its results, known issues and spec deviations.

The test corpus lives in the repo and grows with each milestone:

| Corpus     | Contents                                                                                                 | Used from |
|------------|----------------------------------------------------------------------------------------------------------|-----------|
| STEP parts | Cube with hole, plus 20+ real parts from your CAD system, each with a JSON file of expected measurements | M2        |
| Packages   | Encoded links and HTML files from every released format version                                          | M5        |
| Prints     | Multi-page PDF, DXF with text and blocks, PNG, JPG                                                       | M9        |
