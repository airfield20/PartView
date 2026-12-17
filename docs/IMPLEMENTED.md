# CAD Share Viewer — Implementation report

Newest milestone first. Each milestone adds a section and keeps the earlier ones.

---

## M11 — Shop-floor UX

### Summary

| | |
|---|---|
| Milestone | M11 — Shop-floor UX (without the large-model work, product owner 2026-12-10: "always the real model and only the real model on screen; if it takes a bit to load, so be it") |
| Date | 2026-12-10 |
| Delivered as | *PartView-M11.PartView.html* |

### What M11 adds

| Item | Built |
|---|---|
| Magnifier loupe | Press and hold a finger on the 3D view or a drawing view (450 ms): a round loupe (150 px) appears above the finger (below it near the top of the screen) showing the real model 3× larger, drawn by the same renderer from the same scene, with a crosshair. Slide to aim: what the active tool would pick under the crosshair lights up; orbiting is paused. Lift to pick it, as precisely as a mouse click. A quick tap is still a tap; a second finger cancels; the browser's long-press menu is suppressed. Touch and pen only. |
| Keep screen on | Screen Wake Lock in Machinist View, on by default; taken again when the tab comes back and on the next tap if the browser first refuses. Switch: Display → This device → Keep screen on (greyed out where the browser has no wake lock). |
| Shop theme | **Shop (high contrast)**: black, white and safety yellow. Available to authors (packaged) and on any device. |
| This device | Display → **This device**: a theme for this device only (overrides the part's, never shared), Keep screen on, **Big buttons** (gloves): 48 px touch targets and larger card text. Device settings last for the session (the app keeps no browser storage). |
| Kept as the user set them | Compact 34–38 px controls by default; the side-scrolling card strip instead of a bottom sheet; dark default theme. |
| Not done (by decision) | Mesh decimation, early bounding-box preview, load-time budgets on emulated phones. |

### Implemented (spec, "Mobile and shop-floor UX")

| Item | Status |
|---|---|
| Long-press magnifier loupe | **Done** |
| Keep screen awake, on by default in View mode | **Done** |
| Shop theme, high contrast; light theme available | **Done** (dark stays the default on phones, as the user chose) |
| Touch targets 48 px | **Partial**: 48 px with Big buttons; 34–38 px by default (user request) |
| Callout list as a bottom sheet | **Changed**: side-scrolling card strip (user design, M8) |
| Big readout, forgiving taps, one-tap holes, units badge, portrait and landscape, tablets side by side, progress bar | Done in earlier milestones |
| Fast first view: bounding box before the mesh | **Dropped** (product owner) |

### Automated tests

Unit **174 passed**; URL check OK. E2E (single-file build only): desktop **74 passed**, phone **50 passed**. New `tests/e2e/shopfloor.spec.ts`: a long press shows the loupe with the model in it (not blank), clear of the finger; sliding doesn't orbit; lifting picks the face under the crosshair ("Flat face"); a quick tap is still a tap; the Shop theme on this device recolours the app and the 3D view but isn't in the shared link; Keep screen on holds and releases where the browser allows; Big buttons give 48 px targets.

### Manual checklist

| # | Check | Result |
|---|---|---|
| 1 | Long-press a small edge or hole on a phone; aim with the loupe; lift | Not yet tested |
| 2 | Same on a drawing view | Not yet tested |
| 3 | Open a shared part in Machinist View; leave the phone: the screen stays on | Not yet tested |
| 4 | Display → This device → Shop theme; Big buttons, with gloves | Not yet tested |

---

## After M9 — round 3 (user requests)

| Item | Built |
|---|---|
| Callout names | A callout can have a **name** (editor: Name, up to 60 characters). Without one its name is its measurement type and value, e.g. "Outside diameter Ø 100.000 mm" (a hole pattern: "6× Ø 8.000 on Ø 75.000 mm B.C., EQ SP"; a note: "Note"). The name travels in the package (`name`). |
| Balloons show the name | 3D view: a pill with the number and the name (with the tolerance). Drawing views: the number and a text box (name with tolerance, then the note). Uploaded prints: the number only. Cards and the callout list show a given name. |
| Edit and delete in place | Tap a balloon or pin to select it: **✎ Edit** and **🗑** appear just below it; Delete asks once more ("Delete?") within 3 s. Works in the 3D view, drawing views and on prints. |
| Cards in Author mode | The callout card strip now shows in Author mode too (it was View mode only), each card with ✎ Edit; it sits beside the callout panel when that is open. |
| Fixes | Brand Edit button: stays shown while the mouse moves onto it. Phones: the brand ✎ button was pushed half off the screen by that fix; corrected. |

Tests: unit **174 passed**; E2E single-file desktop **71 passed**, phone **47 passed** (new: names, rename, Edit and two-step Delete from a 3D balloon and from a print pin; the mouse path onto the brand Edit button).

---

## After M9 — round 2 (user requests)

| Item | Built |
|---|---|
| Drawing views fit their areas | Each view of a drawing made from the model frames the part's outline as seen from that side (not its bounding sphere) and fits again whenever its area changes size (split view, turning the phone), until you pan or zoom it; ⤢ fits again. Views are therefore no longer all at one scale. |
| Draggable callout balloons | In the 3D view and in drawing views, drag a balloon to move it; its leader follows from the point it marks. On PDF, DXF and image prints, drag a pin's balloon off the point; a leader joins them. A tap still selects; a drag starts after 4 px. Positions travel in the package (`balloon` px offset; `pin.off` in page fractions). Balloons stay inside their view. |
| Callouts on drawings as text | In drawing views a callout shows as its number plus a plain-text box (value with tolerance, or the pattern; then the note), dragged as one. Uploaded prints and the 3D view show the number only. |
| Hole patterns | New tool **Hole pattern** (strip: *Pattern*): tap one hole; every hole of the same size, parallel axis and depth range on one circle with it is found (holes split into two faces count once; 3 or more). Result: bolt-circle diameter (primary), number of holes, hole diameter, angle between holes and neighbour pitch when equally spaced (or each angle when not), pattern centre. Callout text: "6× Ø 8.000 on Ø 75.000 mm B.C., EQ SP". On DXF prints, tapping a circle that belongs to a pattern gives the same answer. Flange: 6× Ø8 on Ø75, 60° (exact). |
| Testing | **Hosted build no longer tested** (product owner: PartView is deployed as the single HTML file on a static file server). E2E runs the single-file build only; `E2E_TARGET=hosted` still runs the hosted build on request. |

Tests: unit **174 passed** (hole patterns on the flange model and on the flange DXF; refusal for a lone hole; speed on the 400-hole plate). E2E single-file: desktop **70 passed**, phone **46 passed** (new: drag a 3D balloon, drag a print pin, hole pattern on a drawing with a draggable text-box callout).

---

## After M9 — PartView name, branding, themes, compact phone layout (user requests)

| Item | Built |
|---|---|
| Name | The app is now **PartView (free forever)** (header and page text). |
| Branding (author) | Hovering the name in Author mode shows **✎ Edit** (always shown on touch screens). The popup sets **your icon** (any PNG, JPEG, WebP, GIF or SVG: shrunk to 64 px on its short side, then cropped square from the centre; stored as a few-KB WebP or PNG), **your page title** (names the browser tab and replaces the app name in the header), and the **theme**. All three travel in links and HTML files (`manifest.brand`); the machinist sees them, without Edit. |
| Themes | Dark (default), Light, **Blueprint** (blue and white), **Monochrome** (black and white), **Hacker** (black and green), and **Custom** (background, panels, text, accent; the rest is derived). The whole interface and the 3D view (background, model, edges, grid) follow the theme; prints and drawings stay black on white paper. |
| Phones, compact | Less height in the header and tab bar; Fit, Display and Ortho/Persp at 34 px with 12 px text (the spec's 48 px touch minimum relaxed at the user's request: header buttons 38 px, camera controls 34 px); callout cards are one slim row (number, value, tolerance; the note below; 10–12 px text); **Show all / Hide all is one toggle**, the first item of the card list, so it never covers a card; on prints the cards sit under the sheet; the print's page and zoom bar is smaller. |
| Tab bar | The tabs scroll; **Split stays pinned at the right**, always in sight. |

Tests: unit **170 passed** (new `tests/unit/brand.test.ts`: brand and theme parsing, the centre crop, a package carrying the brand); new e2e `tests/e2e/brand.spec.ts` (Edit appears on hover; a 300 × 160 picture becomes a 64 × 64 icon cropped from its centre; title and Hacker theme apply and travel in the link; no Edit in View mode; custom colours). Full matrix: single-file desktop + phone **111 passed** (the 400-hole timing test was left out of that last run; it passed in the run before), hosted desktop **69 passed**, hosted phone **44 passed**; no external URLs.

---

## M9 — Prints

### Summary

| | |
|---|---|
| Milestone | M9 — Prints (PDF, DXF, images), pins, split view, drawings made from the model |
| Date | 2026-12-10 |
| Deployed URL | Not yet deployed (repo not pushed) |
| Example | *Flange with prints.PartView.html*: the flange with a 2-page PDF, a DXF, a scanned print and a drawing made from the model; callout 1 (outside diameter, ±0.05, critical) made on the drawing and pinned on the PDF; callout 2 (bore Ø40) measured on the DXF; a notepad; opens on the drawing |

### What M9 adds

| Item | Built |
|---|---|
| One part = one STEP + its prints | Opening a STEP starts a new part (replacing everything open); PDFs, DXFs, images and drawings join the open part; prints alone (no model) are allowed and still get callouts. Several STEPs at once: the first opens and a notice says the rest were ignored. The file card shows the main file and "+ n prints"; its × closes the whole part. |
| Tabs and split view (user request) | A tab bar under the header: **3D model**, each print, **＋ Drawing** (author, with a model). **Split** shows the model and a print together: side by side on landscape screens, stacked on portrait screens. **Opens on** (author) picks what the machinist sees first (★ on the tab); it travels in the package (`manifest.defaultView`). |
| PDF (pdf.js 6.5, Apache-2.0) | Loaded only when a PDF opens; parses in its own worker (a Blob worker in the single file); `isEvalSupported: false` (CSP has no `unsafe-eval`); no network: standard fonts come from the system. Page switching, wheel/pinch zoom, drag to pan, Fit; the page is re-rendered sharp after each zoom settles (up to 16 MP). |
| Images | PNG, JPEG, WebP, GIF, SVG at full resolution (**no downscaling**, user request). |
| DXF | Our own SVG renderer on dxf-parser (MIT): lines, polylines with bulges, circles, arcs, ellipses, splines, text and MTEXT, blocks (nested, scaled, rotated, arrays) and dimension blocks; layer colours (white drawn black), dashed line types; `$INSUNITS` (mm, inch, cm, m, ft). Vector lines stay sharp at every zoom. **Measure** (on by default): tap a line (length, ΔX, ΔY, angle), circle (Ø, R), arc (R, Ø, angle, arc length); snaps to ends, midpoints and centres; two picks give the gap between parallel lines, the angle between lines, point to line, point to point, centre to centre. **+ Add callout** pins the value on the print. |
| Pins on prints (C-6) | Numbered pins on PDF, DXF and image pages, coloured by severity. **Note** on a print pins a free note (R-1). A 3D callout gets **Pin on a print / Move the pin / Remove the pin** in its editor (the print opens beside the model, the next tap places it). Tapping a pin selects its callout and, with one pane showing, **jumps to the 3D model at the callout's view** (plan test); a card for a print-only callout opens its print, on its page, zoomed to the pin. |
| Drawings made from the model (user request) | **＋ Drawing** opens a picker of 8 views (Front, Top, Right, Isometric, Left, Back, Bottom, Isometric back), each a button with a picture of the part from that side, made by projecting the model (one hidden viewer, about 30 ms a view), and the view's name; plus a name and "Show hidden lines". The drawing is a small definition file in the package; its views are live orthographic viewers in drawing style: white faces, black B-rep edges, **silhouette lines** (the outline of a cylinder seen side-on), dashed grey hidden lines, all at the same scale; drag pans, wheel/pinch zooms. **Every line, corner and face can be tapped and measured with the 3D model's exact values**, using the same tools, result card and dimension lines; values show on the drawing and in the 3D view at once. Callouts made on a drawing keep that view, so their balloon shows on it. |
| Font (user request) | **Lexend** (OFL), designed for easier reading including for people with dyslexia, bundled (no download). |
| Sharing | Links and HTML files carry the whole part: model, prints, drawings, pins, opening view. **Every exported file is named "….PartView.html"** (user request). |
| Test parts | "Parts with prints": the flange with a 2-page A3 PDF drawing, a 1:1 DXF, a scanned JPEG (2481 × 1754) and a drawing made from the model, all generated from the model's own geometry by `tools/m9_make_prints.py` (OpenCascade hidden-line removal); "Prints only": each print alone. |

### Implemented (spec requirement IDs)

| ID | Status | Notes |
|---|---|---|
| F-2 PDF prints, multi-page | **Done** | |
| F-3 DXF prints (2D) | **Done** | Hatch fills, images and 3D entities in DXF are not drawn |
| F-4 Images: PNG, JPG, WebP, GIF, SVG | **Done** | Full resolution |
| F-5 Prints tab with pan, pinch-zoom, pages | **Done** | Tabs per print, plus split view |
| C-6 Pins on prints linked to callouts | **Done** | |
| R-1 Note on a print | **Done** | Machinists can add them too (since M8, user request) |

### Automated tests

| Suite | Result |
|---|---|
| Unit | **165 passed**. New: DXF parsing (shapes, extents, units, blocks, rotation and scale, bulges, inch drawings) and measuring on the flange DXF (Ø100, Ø40, Ø8, centre to centre); the new open-files rule (STEP + prints, prints alone, a new STEP replaces the part); export file names end in `.PartView.html` |
| No-external-URL check | Pass (pdf.js XML namespace names and two dummy URL-parsing bases allowed: never fetched) |
| E2E, single-file build | Desktop **66 passed**; phone **43 passed** |
| E2E, hosted build | Desktop **68 passed**; phone **43 passed** |

New M9 e2e tests (both builds, desktop and phone): STEP + 2-page PDF + DXF + image + drawing open as tabs, pages switch, zoom works, the image keeps 2481 × 1754, no network; DXF bore measures Ø 40.000 mm and becomes a pinned callout; **plan test**: a callout made on the drawing is pinned on the PDF, and tapping that pin returns to the 3D model turned to the callout's front view; a PDF alone opens with no model and takes a pinned note; split view is side by side on desktop and stacked on the phone; the drawing picker shows all 8 pictures, makes a 4-view drawing and measures a face on it; a link opens on the print the author chose; Lexend is in use with no download.

### Manual checklist

| # | Check | Result | Tester / device |
|---|---|---|---|
| 1 | Test parts → Parts with prints: every tab opens; PDF pages, zoom, pinch on a phone | **Pass** | User |
| 2 | DXF: tap circles, lines, two holes; Add callout | **Pass** | User |
| 3 | ＋ Drawing: pictures in the picker; make a drawing; measure on it; Add callout | **Pass** | User |
| 4 | Pin a 3D callout on the PDF; tap the pin; tap the card | **Pass** | User |
| 5 | Split: landscape side by side, portrait stacked (turn the phone) | **Pass** | User |
| 6 | Opens on: share, open the link or file, it starts on that print | **Pass** | User |
| 7 | Open *Flange with prints.PartView.html* on a phone | Not yet tested | |
| 8 | Lexend reads well; nothing looks out of place | Not yet tested | |

### Known issues

1. **Exports are about 13 MB (medium).** Every export carries pdf.js and its worker (about 2.5 MB) even without a PDF; the spec wants libraries only when needed. To trim later.
2. **DXF is parsed on the main thread (low).** A very large DXF (tens of MB) would freeze the page while it opens.
3. **Drawing views are framed to the part's bounding sphere (low).** Thin parts look small; zoom or the view's ⤢ button helps. Views are not aligned in projection, and zoom is per view.
4. **PDF text uses system fonts for the 14 standard PDF fonts (low).** Embedded fonts (almost every CAD-exported PDF) are exact.
5. **On phones the tab bar scrolls sideways**; Split and Opens on are at its end.

### Spec deviations

- Prints and drawings carry callouts in place of the sketch's `pin` on 3D callouts only: a callout can now live only on a print (`on3d: false`), and pins use `{file, page, xy}` as in the spec.
- dxf-viewer (planned) was replaced by dxf-parser + our own SVG renderer: sharper at zoom, and it gives the entities for measuring.
- Drawings made from the model are new (user request), stored as a small `.drawing.json` file in the package.

### Next

M11 — compare its plan with the current UI first; then M6, M10, M12, M13.

---

## M8 — Callouts and notes

### Summary

| | |
|---|---|
| Milestone | M8 — Authoring: callouts and notes |
| Date | 2026-12-10 |
| Deployed URL | Not yet deployed (repo not pushed) |
| Example | *Flange with callouts.html*: three callouts (critical hole with ± tolerance, outside edge, a free note), a notepad and a saved view |

### What M8 adds

| Item | Built |
|---|---|
| Callout model (`src/callouts/model.ts`) | Measurement callouts and free notes. Each keeps its picks (B-rep ids and points), **the measured value itself** (C-8), a balloon anchor, a note (500 characters), an optional tolerance (± or limits in the value's units, plus spec text), a severity (info, check, critical), **the camera view it was made in**, and who added it (author or machinist). Parsing drops a damaged callout, never the package, and renumbers. |
| Package format | New optional manifest fields, all within format v1: `callouts` (filled), `notepad`, `start` (the opening view), `views` (named views only). M5 packages still open (their `views[0]` "Saved view" is treated as the opening view), and M5-style manifests encode byte for byte as before; the golden vectors are unchanged. |
| Author mode | **Add callout** on every measurement result; a **Note** tool in the strip (tap the part, write the note). The editor dialog: note, tolerance (None / ± / Limits, in the session units, or degrees for angles), spec, severity, "Use the current view", delete. A **Callouts (n)** header button opens a panel from the left: **Notes for the machinist** (the notepad, 4,000 characters), the **callout list** (tap to show, ↑↓ to renumber, ✎ to edit), **Show all / Hide all**, and **Saved views** (save, rename, show, delete). |
| Balloons | Numbered circles with a leader to the anchor, drawn over the canvas, coloured by severity (blue, amber, red), dashed when added by the machinist, enlarged when selected. They sit up and to the right of the anchor on screen, so at the callout's own view they land where the author saw them. Bigger tap area on touch screens. |
| Showing a callout | Tapping a card, list row or balloon turns the camera smoothly (0.5 s) to the callout's view, highlights its geometry, and redraws its dimension lines from the picks (the stored value shows even if that fails). |
| Machinist View (user request) | A **side-scrolling strip of callout cards** along the bottom: number, title, value, tolerance, note, "Added by machinist"; tapping one shows it as above. **Show all** and **Hide all** stay pinned at the strip's left; both turn to the corner view, framed to fit. **Views (n)** dropdown and the **notepad** under the camera controls; the notepad can be hidden ("Hide notes" / "Notes"), and starts folded on phones. Machinists can add callouts (Add callout, Note tool) and edit any callout (✎ on a card), with the same editor. |
| Share | The link title defaults to the file name and callout count ("flange_mm_AP242 — 3 callouts"); links and HTML files carry callouts, notepad and views. |

### Implemented (spec requirement IDs)

| ID | Status | Notes |
|---|---|---|
| C-1 Measurement → numbered balloon | **Done** | |
| C-2 Note per callout (500 characters) | **Done** | |
| C-3 Tolerance (± or limits) and spec text | **Done** | |
| C-4 Callout list; tap flies the camera and highlights | **Done** | Author panel and machinist cards |
| C-5 Free note pinned to a point | **Done** | Note tool |
| C-6 Pins on prints | Done in M9 | |
| C-7 Severity colour tag | **Done** | |
| C-8 Stored geometry reference and value | **Done** | |
| V-7 Saved views listed for the machinist | **Done** | |
| Author-set units and precision in the manifest | **Done** | Since M5 |

### Automated tests

| Suite | Result |
|---|---|
| Unit | **158 passed**. New (`tests/unit/callouts.test.ts`): callouts round-trip through package JSON with their values; damaged callouts dropped, numbers made consecutive, notes clamped; tolerance text (±, +/−, limits, spec); store actions (add, edit, move, remove, notepad, views, fly-to; closing the part clears them); a full package with callouts, notepad, views and opening view decodes identically; M5-style manifests encode exactly as before |
| No-external-URL check | Pass |
| E2E, single-file build, desktop + phone | **93 passed** |
| E2E, hosted build, desktop + phone | **94 passed** |

New M8 e2e tests (both builds), the plan's test: on desktop the author adds a hole callout (note, ± tolerance, critical), an edge callout from the top view, and a free note; writes the notepad; saves and names a view; the link title reads "… — 3 callouts". On a phone the machinist sees three cards with the right values, tolerance and notes; tapping card 2 turns to the top view with its balloon and geometry highlighted, card 3 back to its corner view; Hide all removes the balloons and fits the corner view, Show all brings them back; the notepad starts folded and opens; a saved view opens. On desktop the machinist adds a callout (marked "Added by machinist") and edits the author's note; the notepad hides.

### Manual checklist

| # | Check | Result | Tester / device |
|---|---|---|---|
| 1 | Author: three callouts (Add callout and the Note tool), a note and tolerance on one, the notepad, a saved view | Not yet tested | |
| 2 | Share → HTML file (or the attached example); open it on a phone | Not yet tested | |
| 3 | Tap each card: the camera turns to the callout, the balloon sits where the author placed it | Not yet tested | |
| 4 | Show all / Hide all; notes shown and hidden; Views | Not yet tested | |
| 5 | As the machinist: add a callout, edit one | Not yet tested | |

### Known issues

1. **Balloons can overlap (low).** Each sits at a fixed offset from its anchor; two callouts close together overlap. Dragging balloons is not built.
2. **Machinist callouts stay on the machinist's screen (by design for now).** Sending them back is M10 (replies); until then, "Open in Author mode" and Share passes them on.
3. **A callout's view keeps the current projection (low).** Showing a callout turns the camera, but doesn't switch between Ortho and Persp.

### Spec deviations

- Callout JSON differs from the spec's sketch (`refs` hold B-rep ids of the importer with points, `value` is the measurement snapshot, `tol` is structured, plus `view`, `severity`, `by`). The format isn't released, and the parser accepts only this shape.
- Machinists can add and edit callouts in View mode (user request), not only reply (M10).

### Next

M9 — Prints.

---

## M7 — HTML export

### Summary

| | |
|---|---|
| Milestone | M7 — HTML export |
| Date | 2026-12-10 |
| Schedule | Built before M6 at the product owner's request: new order M7 → M8 → M9 → M11 → M6 → M10 → M12 → M13 (noted in the plan) |
| Deployed URL | Not yet deployed (repo not pushed) |
| Export size | **10.7 MB plus the package** (the app with its STEP engine; no test parts). The flange example is 10.7 MB |

### What M7 adds

| Item | Built |
|---|---|
| HTML export (`src/share/htmlExport.ts`) | The single-file app with the package in `<script type="application/octet-stream" id="pkg">`, as the spec says: complete viewer, WASM inlined, workers from Blob URLs, works offline from `file://`. File name from the link title (letters, digits, spaces, `._-`). Downloaded through the browser. |
| Template, single file or export | Built from the running document itself: the rendered UI, ready flag, title, test parts and any old package are removed; the two big WASM blocks pass through as they are (never copied into new strings). So an export can export again, from Author mode. |
| Template, hosted site | The build writes `dist/viewer-template.html` (the single-file app without test parts). The codec worker fetches it and hands back a Blob; slicing a Blob costs nothing (fetching or decoding 11 MB on the main thread took 50–200 ms). |
| Share panel | The HTML file button works for any part size, and is the one recommended whenever the link is too long for Teams/Slack. It says "Making the file…" while busy, then the file name and size. |
| Opening an export | Opens in **Machinist View** in the author's units and view, with **Open in Author mode** (already built in M5); no Test parts menu in an export. Works with the network off. |
| Share note | "Anyone with the link or file can open the part." (passwords postponed) |

### Implemented (spec requirement IDs, changes since M5)

| ID / item | Status | Notes |
|---|---|---|
| HTML file mode (complete app, WASM inlined, Blob workers, `#pkg` block, View mode + Open in Author mode) | **Done** | Only the STEP engine and the codec ride along; print libraries come with M9 |
| Share panel offers the HTML file when a link doesn't fit | **Done** | Recommended automatically |
| Password-protected exports | Postponed | With M6, after M11 |

### Automated tests

| Suite | Result |
|---|---|
| Unit | **149 passed** (share tiers: the HTML file fits any size) |
| No-external-URL check | Pass (now also scans `dist/viewer-template.html`) |
| E2E, single-file build, desktop + phone | **91 passed** |
| E2E, hosted build, desktop + phone | **92 passed** |

New M7 e2e tests (both builds): the flange (link about 8,300 characters) recommends the HTML file; the export runs with **no main-thread task over 50 ms**; the file holds the package block and the STEP engine and **no test parts**; opened from disk **with the network off**, it shows Machinist View, Open in Author mode, no Test parts menu, and a tap on a hole reads its diameter (desktop and phone). Export again from an opened export in Author mode: one package block, no run-time leftovers, about the same size, and the copy measures the cube's box correctly.

### Manual checklist

| # | Check | Result | Tester / device |
|---|---|---|---|
| 1–5 | Export, email, open offline on desktop and phones, measure a hole, re-export | **Pass** ("tested, works well") | User, 2026-12-10 |

### Known issues

1. **iPhone opening (unknown until tested).** iOS may show an HTML attachment as a preview without running it; opening it in Safari (Share → Open in Safari, or from Files) may be needed. Tracked by check 4.
2. **10.7 MB per export (by design).** Most of it is the STEP engine. Fine for email (Gmail 25 MB, Outlook usually 20 MB), Teams, Slack and shared drives.
3. **No password on exports (postponed with M6).** Anyone holding the file can open the part.

### Next

M8 — Callouts and notes.

---

## M5 — Package format and links

### Summary

| | |
|---|---|
| Milestone | M5 — Package format and links (first sharing milestone) |
| Date | 2026-12-10 |
| Deployed URL | Not yet deployed (repo not pushed). Links point at the page they were made on: from the single file that's a `file://` address, which opens on the same computer only. A phone needs the hosted build. |
| Single-file build | `dist-single/cad-share-viewer.html`, **11.3 MB** (+0.77 MB: Brotli WASM, gzip + base64) |
| Hosted build | Brotli as `assets/brotli-wasm-gz-*.bin` (**0.57 MB**), fetched the first time a package is packed or opened |
| Cube link | **4,265 characters** (3.07 KB package from an 18.6 KB STEP file): fits Email, Teams/Slack and web pages; not QR or text message |

### What M5 adds

| Item | Built |
|---|---|
| codec v1 (`src/codec/`) | Container `[u32 manifest length][manifest JSON]` then `[u32 length][bytes]` per embedded file (little-endian); one compressed stream; **2-byte header**: format version (1), then codec id in the low 4 bits (0 deflate-raw, 1 Brotli) and flags in the high 4 (0x10 encrypted, reserved for M6; 0x20 has images); base64url without padding. Pure, with the compressors injected, so the same code runs in the worker and in Node tests. |
| Compression | **Brotli** (`brotli-wasm` 3.0.1, Apache-2.0) per the M0 decision: quality 11 up to 400 KB of files, 9 above (q11 gets slow on big files). deflate-raw (native) stays as codec 0, and both decode forever. |
| Manifest v1 | `v`, `title`, `units` (display, decimals), `files` (id, name, type, bytes, sha256; **either embedded or `url` + sha256**, https only), `views` (saved camera: cam, target, ortho), and **`callouts` and `replies` reserved, always empty**. Written with a fixed key order, so the same package always encodes to the same text. Validated on decode with readable messages. |
| Codec worker | Packing and unpacking run in `codec.worker.ts` (main thread stays free): SHA-256 of each file, compression, base64url, and a per-file breakdown of the compressed size. |
| Links | `<page address>#1.<payload>`. The fragment never reaches a server. |
| Opening links (boot) | A `#1.` fragment opens on load, or when pasted into an open tab (`hashchange`). It opens in **View mode** ("3D Model Machinist View"), in the **author's units and decimals**, on the **author's saved view**, and measuring works as usual. "Open in Author mode" switches to editing. A damaged or cut-off link names the problem; an ordinary `#section` is ignored. Files referenced by URL download with progress and a warning if their hash changed. Opening your own file afterwards drops the link from the address bar. |
| Share panel | **Share** button (Author mode, needs an open STEP file). Editable link title (defaults to the file name), package and link size, a breakdown bar per file, and a grid of icon buttons (see Added after QA), each saying whether the link fits. Phones get a bottom sheet. |
| Copy | Teams or Slack and Email write `text/html` (a titled hyperlink) and `text/plain` (the URL) at once; falls back to plain text, then to a selectable text box. Embed in a web page copies `<a href>` code; Share with an AI assistant copies `[title](url)`. **Try the link in a new tab** opens it. |
| Tier table | `src/share/tiers.ts`, one config table (spec limits: 1,500 / 2,000 / 8,000 / 64,000 characters), with `fitChannels`, `preselect` and the shortfall estimate. |
| Golden vectors | `test-files/golden/`: four packages (deflate empty; deflate cube; Brotli cube in inches; Brotli with a URL-referenced file and a Unicode note) and `index.json` with each one's expected manifest, file hashes, and **the hash of the vector text itself**, so a regenerated vector fails the test. `scripts/make-golden.ts` never overwrites an existing vector. |

### Added after QA (2026-12-10)

- **Share panel redesign (user request):** a grid of icon buttons instead of a table, in this order: **Teams or Slack** (recommended when the link fits), **HTML file** (recommended when it doesn't; any size, arrives in M7), **Email**, **Embed in a web page** (copies HTML link code). A separate **Share with an AI assistant** button copies a Markdown link. **QR code and Text message were removed** at the user's request (spec deviation; their tiers stay in the config table). Each button copies straight away and says whether the link fits.
- **Teams/Slack titled link (QA finding):** the copy writes both a titled link and the address (the automated test reads both back). The QA test used the single file, whose links are `file://` addresses; chat apps only make web addresses into links, so they pasted plain text. The panel now says so when the app runs from a file. Needs a recheck with the hosted build.
- **Header buttons and view controls (user request, second round):** Open files and Share moved into the header (icons only on phones), beside the file card and Test parts. **Fit** sits right under the view cube, above Display; below Display an **Ortho | Persp** left/right toggle (Ortho default) replaces the old toggle button. The **Iso button is gone**: the view cube has a **sphere on each of its 8 corners**; clicking one turns to that corner view (the far, hidden corner is left out). Corner targets are 22 px with a mouse and 36 px on phones (30 px after the cube's phone scaling; 48 px would cover most of each face, so this is a noted exception to the 48 px rule).
- **Display menu Escape (test fix):** Escape is handled on the menu itself, so it closes the menu even when pressed right after opening it.
- **Perspective edge picking (user report, fixed):** in Persp, edges nearest the camera didn't light up or pick, except near their ends. Cause: the 3D point under the pointer was found by interpolating along the edge in screen space, which is exact only in ortho; with perspective foreshortening the point slid along the edge, behind the face, and failed the visibility check. Now the point is taken on the edge where it's closest to the pointer's ray (exact in both projections). New test: the demo box in perspective, zoomed in, every visible edge picked at 20 %, 50 % and 80 % of its length (27 misses before the fix, none after). Present since M3.
- **Smooth view cube turns (user request):** clicking a cube face or corner sphere turns the camera over 0.5 s (0.8 s at first, shortened on request), easing in and out (ease power 1.5 after a follow-up request: quicker to start and stop, half the top speed of the first version), so the eye can follow the rotation (direction by spherical interpolation; front to back goes round the part). It jumps instantly when the system asks for reduced motion, and stops the moment the user grabs the view. Fit, file opening and saved views stay instant. New test checks the camera is part way after 0.15 s, ends on the view, stops on a grab, and jumps with reduced motion.
- **Tests after these changes:** unit 149 passed; single-file build desktop + phone 88 passed; hosted build desktop + phone 89 passed; no failures.
- **Header instead of sidebar (user request):** the open file's card (name, size, faces/triangles/units, errors, close ×) sits in the header; the side panel and the phone's files sheet are gone, so the 3D view gets the full width. **Test parts** are a dropdown in the header, marked temporary: they are removed in the final version. On phones the header wraps to a second row for the file card and Test parts.
- **Layout (user request):** the tool strip is pinned flat along the bottom edge of the 3D view. Open files, Share, Fit, Iso and Ortho/Persp moved to a column at top right, under the Display button (the Display menu opens over it). On phones the column shows icons only (48 px, labels kept for screen readers), so it stays narrow beside the part. The result card sits above the strip on phones.

### Implemented (spec requirement IDs, changes since M4)

| ID / item | Status | Notes |
|---|---|---|
| Encoding pipeline steps 1, 2, 4, 5 | **Done** | Step 3 (encryption) is M6; its header flag is reserved |
| Compression (Brotli default, deflate fallback) | **Done** | |
| Manifest v1, files by URL entries | **Done** | Adding files by URL in the UI isn't in M5; opening them is |
| Link mode, Copy link (rich + plain), Markdown | **Done** | |
| QR code, text message channels | **Removed** | User request after QA |
| Share panel with tiers, fits/doesn't fit, preselect, breakdown, what would make it fit | **Done** | Image downscaling advice waits for prints (M9) |
| Saved view, author units in the package | **Done** | |
| Password protection | Not started | M6 |
| HTML file mode | Not started | M7 (row shown as "In M7") |

### Automated tests

Run on 2026-12-10 (Chrome for Testing, software WebGL).

| Suite | Result |
|---|---|
| Typecheck (strict) | Pass |
| Unit (Vitest) | **149 passed**. New for M5: base64url (every length, RFC 4648 vectors, tolerant of line breaks and padding); header (version, codec, flags; newer versions refused with a message); container (round trip, truncation); packages round-trip with both codecs, Brotli at least 15 % smaller than deflate, deterministic output, cut-off and altered links give readable errors; manifest validation; **golden vectors decode identically and are unchanged**; tier table, preselection, rich-link and Markdown escaping |
| No-external-URL check | Pass |
| E2E, Chromium desktop + Pixel 7, hosted + single-file | **171 passed, 0 failed, 0 flaky**, 53 skipped by design (includes the M4 long-task checks, passing with the layer fix) |

Re-run after the QA changes (header, share grid, layout), split so no single run takes more than about 6 minutes: single-file build, desktop **52 passed** and phone **33 passed**; hosted build, desktop and phone **86 passed**; unit **149 passed**. No failures.

New M5 e2e tests (both builds): share the cube in inches from the top view, then open the link in another tab: the same part, view direction, target, distance and projection, in inches, in View mode, measuring the box in inches, then Author mode; the channel table marks Email, Teams/Slack as fitting and QR, text message as not, with Email preselected; editing the title changes the link; Copy link puts a titled `<a>` and the plain URL on the clipboard, and Copy Markdown `[title](url)`; both golden cube packages open in the app; a link pasted into an open tab opens without reloading and a damaged one says so; `#section-2` is ignored; opening a file by hand after a link clears the fragment and returns to Author mode; Share is off for the demo box.

### Manual checklist

The single file's links are `file://` links: they open on the computer that has the file (paste into the address bar). The plan's phone test needs the hosted build.

| # | Check | Result | Tester / device |
|---|---|---|---|
| 1 | Open the cube (Test parts), turn to a view you like, click **Share**: the table shows Email ✓, QR ✗; Email preselected | **Pass** (then redesigned on request) | User / desktop, 2026-12-10 |
| 1b | Teams or Slack: pasted link shows its title | **Fail with file:// links** (expected: chat apps don't link `file://`); recheck on the hosted build | User / desktop, 2026-12-10 |
| 2 | **Copy link**, paste into an email or Word: a titled link appears; paste into Notepad: the address | **Pass** | User / desktop, 2026-12-10 |
| 3 | Paste the link into a new tab: same part, same view, same units, "Machinist View", **Open in Author mode** button | **Pass** | User / desktop, 2026-12-10 |
| 4 | Change the title in the share panel, copy again: the pasted link shows the new title | Not yet tested | |
| 5 | Switch to inches, share, open: opens in inches | Not yet tested | |
| 6 | Cut the end off a link and open it: a clear "damaged or cut off" message | Not yet tested | |
| 7 | Plan test on a phone (hosted build): open the emailed link on a phone | Blocked: not deployed yet | |

### Known issues

1. **Links from the single file are `file://` links (high until deployed).** They only open on the same computer. Links from the hosted build are real web links. Deploying to GitHub Pages is still open.
2. **Teams/Slack titled links not yet seen working (medium).** File links paste as plain text in chat apps; needs a check with the hosted build.
3. **Package units lock for the session (low).** After a package opens in inches, opening your own file keeps inches until you switch.
4. **Breakdown sizes are estimates (low).** Each file is compressed alone at a fast setting and scaled to the real total.
5. Carried from M4: angle arcs float between picks; the single file is now 11.3 MB.

### Spec deviations

- QR code and text message aren't offered (user request); Teams or Slack is recommended first, and "Share with an AI assistant" is its own button.
- The spec's header has three items in two bytes; the codec id and flags share byte 1 (4 bits each).
- Container lengths are little-endian (the spec doesn't say).
- Links open in View mode with an "Open in Author mode" button; the spec states this for HTML files (M7) and Workflow B implies it for links.

### Next

M6 — Password encryption.

---

## M4 — Measurement tools

### Summary

| | |
|---|---|
| Milestone | M4 — Measurement tools (the last foundation milestone) |
| Date | 2026-12-10 |
| Deployed URL | Not yet deployed (repo not pushed) |
| Single-file build | `dist-single/cad-share-viewer.html`, about **10.5 MB**, test parts built in |
| Acceptance | **51 reference measurements** on 7 test parts match OpenCascade to **0.001 mm / 0.001°** (in fact to 10⁻⁶) |

### What M4 adds

| Item | Built |
|---|---|
| measure module (`src/measure/`) | Pure functions over the B-rep data, no three.js or DOM, so every value is unit-tested in Node. Each picked item becomes a *feature*: a plane (outward normal), an axis (cylinder, cone, circle; with radius, hole or boss, end centres), a line, or a point (exact for corners, circle, hole and sphere centres). Distances and angles are computed between features, never from the mesh. |
| tools module (`src/tools/registry.ts`) | Tool registry (plan seam): each tool declares its picks, the item kinds it may pick, an accept rule with a readable hint, and a compute function. One shared pick flow for all tools: refuse with a hint, start over after a result, keep a datum, clear on empty space, refuse picking the same item twice. |
| Smart pick (default) | One tap: hole or shaft → diameter (and depth); fillet (torus, or a quarter-round cylinder band) → radius; countersink or chamfer → included angle; edge → length, or circle diameter, or arc radius; corner → coordinates; flat face → area and normal. |
| M-1 Hole | Diameter, radius, depth (from the face's boundary along the axis), centre at the end nearest the tap, axis. Countersinks: included angle, large and small diameter. Hole vs outside diameter from the outward normal. |
| M-2 Face to face | Parallel planes → distance; cylinders → axis distance; not parallel → the angle, with a note. |
| M-3 Edge | Line length and ΔX/ΔY/ΔZ; arc radius, diameter, arc angle, arc length; circle diameter and circumference. |
| M-4 Point to point | Exact between corners, circle centres, hole centres; a pick on a face uses the picked point and shows **≈** with a note. |
| M-5 Axis to face | Axis of a hole or shaft to a flat face (either order), or axis to axis. |
| M-6 Hole to hole | Centre distance between parallel axes plus the wall (edge to edge); skew axes give the shortest distance. |
| M-7 Fillet | Torus tube radius (fillet or round), cylinder radius (inside or outside), sphere radius, arc radius. |
| M-8 Angle | Any two of flat face, straight edge, axis: face–face, line–line, line–face; acute angle plus its supplement. |
| M-9 Bounding box | Exact B-rep box: X × Y × Z, corners, diagonal; drawn as a box with three labels. No pick needed. |
| M-10 Datum | First pick sets a datum (corner, hole centre, flat face, edge or axis); every later pick shows its position from it (X/Y/Z from a datum point; signed distance from a datum face). The datum stays until changed, the tool is chosen again, or the part changes. |
| Dimension lines | Drawn on top of the model: linear dimensions with end dots, diameter circles, radius leaders, angle arcs, centre lines, the box; labels are HTML over the canvas (crisp, readable on phones) and follow the camera. |
| Result card | Large value (34 px desktop, 28 px phone), title, more values, notes, the datum, prompts and hints. Desktop: top left. Phone: above the tool strip, clear of the view cube and Display menu. The smart-pick card keeps the M3 B-rep details under **Details**. Replaces the M3 debug panel. |
| Tool strip | Smart, Hole, Face↔Face, Edge, Point↔Point, Axis↔Face, Hole↔Hole, Fillet, Angle, Box, Datum; above the bottom toolbar, scrolls sideways on phones. |
| Units | mm/in switch and decimals (0–6) on the card; the top-bar units badge toggles too. A file sets its units (inches with 4 decimals, mm with 3) until the user chooses; after that the choice holds for the session. Angles use the same decimals, up to 3. |
| Picking per tool | The viewer only picks the kinds a tool can use (a face tool isn't stolen by an edge near the pointer), and the hover preview shows only what the tool would accept. Multiple picks: first orange, second blue, a datum green. |

### Implemented (spec requirement IDs, changes since M3)

| ID / item | Status | Notes |
|---|---|---|
| M-1 … M-10 | **Done** | See above |
| Smart pick | **Done** | |
| Dimension lines and result card | **Done** | |
| mm/inch switch, decimals | **Done** | Session only; the package keeps the author's units (M5) |
| Debug panel | Removed | Its details live under the smart-pick card's Details |

### Automated tests

Run on 2026-12-10 (Chrome for Testing, software WebGL).

| Suite | Result |
|---|---|
| Typecheck (strict) | Pass |
| Unit (Vitest) | **125 passed**. New: `tests/unit/measure.test.ts` runs the 51 reference cases through the real pick flow and tools (every tool, all 7 good test parts) and checks each value to 0.001; the pick flow (refusals, restart, datum, empty space, duplicates) on the demo box |
| Reference values | `tools/m4_measure_truth.py` picks faces, edges and corners by geometry and computes each value with OpenCascade (BRepAdaptor parameters, GCPnts lengths, gp and BRepExtrema distances, UV extents), independently of the app's code; every value is also asserted against the part's design value. Output: `test-files/expected/measurements.json` |
| No-external-URL check | Pass |
| E2E, Chromium desktop + Pixel 7, hosted + single-file | **146 passed, 4 failed, 38 skipped** on the M4 build. The 4 failures were long-task checks: 52–61 ms spent compositing page layers (no app code), intermittent under parallel load (1 in 12 on a rerun). Fixed in the M5 build: the empty dimension-label layer is hidden and labels no longer force their own layers. See M5 for the run with the fix. |

New M4 e2e tests (both builds): one tap on the cube's hole → "Ø 20.000 mm" with a dimension label; face to face across the demo box → 50.000 mm, then 1.969 in and 1.9685 in with one more decimal (card, label and badge); a tool refuses a flat face with a hint; bounding box of the flange with three labels; point to point and datum between corners, datum kept after tapping empty space; hover previews only what the tool accepts. M3 picking tests now read the smart-pick card.

### Manual checklist

All with the built-in **Test parts** (Files panel).

| # | Check | Result | Tester / device |
|---|---|---|---|
| 1 | Cube: tap the hole (Smart) → Ø 20.000 mm, depth 50.000 mm, a diameter circle on the hole | **Pass** | User / desktop, 2026-12-10 |
| 2 | Flange: Hole↔Hole on two neighbouring bolt holes → 37.500 mm, wall 29.500 mm | **Pass** | User / desktop, 2026-12-10 |
| 3 | Flange: tap a countersink (Smart) → 90.000°, large Ø 12.000 mm | **Pass** (90°) | User / desktop, 2026-12-10 |
| 4 | L-bracket (inches): tap the inside fillet → R 0.1250 in; switch to mm → R 3.175 mm | **Pass** | User / desktop, 2026-12-10 |
| 5 | Face↔Face on the flange top and bottom → 12.000 mm (orbit to reach the bottom) | Not yet tested | |
| 6 | Box on any part → matches the part's size | Not yet tested | |
| 7 | Datum: corner, then other corners and holes → X/Y/Z from the datum | Not yet tested | |
| 8 | Phone: tool strip scrolls, the card doesn't cover the view cube, taps measure | Not yet tested | |
| 9 | Layout: result card and labels readable; tool strip out of the way | **Changed after QA**: the tool strip covered the bottom buttons. Now pinned to the bottom edge, and the buttons moved to top right (see M5, Added after QA) | User / desktop, 2026-12-10 |

### Known issues

1. **Angle arcs are drawn between the picked points (low).** For two faces far apart the arc floats between them rather than at their shared edge.
2. **Hole depth is the face's own length (by design).** A counterbored or countersunk hole shows the depth of the picked cylinder only; tap the countersink for its depth.
3. **Smart pick decides "fillet" for a cylinder face that spans at most 90° and has no full circle (low).** A partial hole cut by a pocket can read as a radius; the Hole tool always gives the diameter.
4. Carried: phone load time (M11), STEP colours by own parser, test parts in every build.

### Spec deviations

- The spec doesn't define how each tool picks; the pick rules and hints above are app choices.
- Values on faces without a closed form (free-form surfaces) are limited to area and picked points.

### Next

M5 — Package format and links (built the same day).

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
| 0c | M3 third build (colours, Display menu, one file): "Looks good" | **Pass** | User / desktop, 2026-12-09 |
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

## After M11 — machining requests (M9 QA feedback)

- **Sharp corner for radii.** Measuring a corner radius (on the arc edge or the round face) also gives the sharp corner. That is the point where the two straight lines it rounds would meet, as programmed. Alongside it come the corner angle, the setback from the corner to each tangent point, and both tangent points. On DXF prints, arcs give the corner X/Y, the angle and the setback.
- **Kept points.** A sharp corner stays on the model as a magenta point after you measure a radius, in the 3D view and in the drawing views. It snaps like a corner, so Point↔Point, the Smart tool and the Zero tool can use it. The result card shows how many points are kept and has a Clear link. Kept points last for the session only. They are cleared when the model is replaced.
- **Point↔Point legs.** Besides the direct line, the dimension draws a red ΔX leg, then a green ΔY leg, then a blue ΔZ leg, each labelled with its own signed distance from the first point to the second (for example ΔX −60.000). A leg of zero length is skipped.
- **One origin.** Only the zero marker is drawn. The direction arrows by the grid show only when there is no zero, for example on the demo box.
- **Phone result bar.** The result card sits at the top of the view as a slim bar. Extra values and the units control are under "More values".
- **Zero point (author).** By default the zero is the corner of the part's box. The Zero tool can set it at a vertex, the centre of a circle, the centre of a face, the meeting point of two straight edges, any box corner, or the box centre. All points and X/Y/Z values read from the zero, and the zero is saved in the shared part.
- **S Pen.** Pressing the pen's side button while the tip touches or hovers the screen deselects everything. Releasing the button no longer counts as a press, so every press works, not only the first. With the device setting "S Pen button from a distance" (off by default), the button also deselects with the pen away from the screen. For that, Air actions on the phone must send media controls. PartView keeps the media session with a silent sound loop and treats play/pause/next/previous, from the media-session handlers or from media-key keydown events, as the pen button. While on, it takes over play/pause and may pause other audio.

## Section plane (from M12, built early on request)

- **Section** button beside Fit, in both modes. The panel offers:
  - **X / Y / Z**: cut across that axis, starting halfway through the part.
  - **Face**: tap a flat face to cut parallel to it, or tap a hole (any cylinder or cone) to cut through its axis, facing you.
  - A slider, and a typed position. The position reads from the zero for X/Y/Z, from the face, or from the axis.
  - **Flip** and **Off**.
- The side of the cut nearest the camera is hidden, so you look into the cut. The cut faces are filled orange and hatched.
- The grid, dimensions, callouts, kept points and zero marker aren't cut.
- **Measuring:** geometry the cut reveals (bore walls, countersinks, inside faces) picks and measures as usual. Cut-away geometry and anything behind a filled cut face can't be picked.
- **Rendering:** two passes. Pass one draws the model with the renderer's clipping plane, counting back and front faces in the stencil buffer. Pass two draws, uncut and without clearing, the cap plane (only where the stencil count is non-zero) and the helpers. The renderer and the loupe's render target have a stencil buffer. The background is suspended in pass two, since a colour background forces a clear.
- **Phones:** the panel docks above the tool strip.
- **Not saved:** the section is session only and isn't part of the shared package. It is cleared when the part changes.

## M13 — Files by URL (for a PartView on a static web server)

Use case: PartView is one HTML file on a static server, next to the part's STEP file and prints. A blog post links to it. Updating the STEP or a print on the server needs no new PartView file.

- **Files panel:** the folder button on the file card, in both modes.
  - **Add by URL** (Author mode) uses the exact link typed, with no default path. The Add button is disabled while the field is empty.
  - A relative link (`flange.step`, `prints/flange.pdf`) resolves next to the PartView page. http(s) links also work: the CSP allows the page's own server and any https host.
  - The file loads like a picked one: a STEP starts a new part, a print joins it. It stays *linked*: its manifest entry keeps `url` (exactly as typed) and `fp`.
  - If it can't be loaded, a message says so: `Couldn't load "x" from link: not found (HTTP 404).` There is no other fallback (product owner).
- **Loading:** a linked file is fetched with `cache: 'no-cache'`, so the server's current copy is always used. Progress is shown per file.
- **Fingerprint** (`src/share/fingerprint.ts`): `size-checksum`, using a 53-bit cyrb53. It's plain JS because `crypto.subtle` isn't available on plain-http servers.
  - On load, a linked file whose fingerprint differs from the stored one is recorded in `state.changed`.
  - Callouts on it are hidden (`shownCallouts`): 3D callouts if the model changed, callouts pinned on it if a print changed. A banner says why.
- **Use new file** (Author mode; banner or Files panel):
  - Records the new fingerprint and shows the callouts again, each with `outdated: true`.
  - An Outdated badge shows on cards, the author list and 3D balloons until the callout is edited (any change but dragging its balloon) or **Mark correct** is pressed.
  - Outdated travels with the package.
- **Share:** linked files stay links. **Pack linked files inside** (off by default, shown only when there are linked files) packs copies instead.
  - The panel lists the linked files and explains each state: small and always current but only where the links work (for relative links: same folder, same server), or self-contained/offline but bigger and frozen.
  - The HTML-file tile and the saved-file message say where the file must go when the files stay linked.
- **Download any file** (both modes):
  - The original of every file (STEP, PDF, DXF, image).
  - The 3D view, and each drawing made from the model, as PNG or a one-page lossless PDF (`src/share/exportView.ts`).
  - The picture is drawn from the WebGL views (rendered fresh), the HTML labels and boxes, and the SVG leaders, in page order. The `[data-export-skip]` hint and buttons are left out.
- **Codec:** `url` may be relative or http(s); other schemes are refused. `fp` is kept only on linked files.
- **Not done (by request):** encryption; loading from other sites beyond what their servers allow.
- **Tests:**
  - `tests/e2e/linked.spec.ts` serves a temp folder over a local http server: author adds by URL, exports the website copy, then the files are changed or deleted on the "server". It also covers downloads.
  - `tests/unit/linked.test.ts` and `codec.test.ts`.

## Test parts by URL, the website folder, GitHub Pages

- **Test parts:** the app carries only the menu list (a small JSON block, left out of HTML exports). Each file loads by URL from `test-parts/` next to the app, as a linked file, through `openLinks` (the same path as Add by URL). The app file shrank by about 600 KB. Opened straight from disk (file://), test parts can't load, and the message says so.
- **Site folder:** `site/` is made by `scripts/make-site.mjs` as part of `npm run build:single`. It contains the home page from `site-src/`, `PartView.PartView.html`, `test-parts/` and `.nojekyll`.
- **Home page:** `site-src/index.html`, static, with no external requests. The screenshots are of the real app (`tools/site-shots.mjs`).
- **GitHub Actions:** `.github/workflows/pages.yml` runs on push to main: npm ci, type check, build:single, then publishes `site/` to Pages.
- **E2E:** tests now open the app over http from `site/`, served by `scripts/serve-static.mjs` on port 4174 (Playwright webServer), as deployed.

## M12 — Embeds (the rest of M12)

- **Scope (product owner, 2026-12-13):** the embed view and Copy embed code. The QR code channel stays out (removed from the Share panel at the owner's request on 2026-12-10, confirmed again). Data URI embeds were dropped in M0 (a viewer-sized `data:` page doesn't load). The section plane was built earlier.
- **Embed view:** `PartView.PartView.html?embed#1.<payload>` (`src/share/embed.ts`). PartView ships as one HTML file, so it's a query on that page instead of the spec's `/embed` route.
  - View mode from the start, even before a package opens; no author tools (no Open files, Share, Callouts panel, Test parts, brand editing, Open in Author mode); no drop zone.
  - A slim toolbar (`EmbedBar`): the part's title (the browser tab keeps "3D Model Machinist View - …"), the units badge, a new-tab link to the full app at the same part (the address without `?embed`), and **Open full screen**.
  - Open full screen uses the Fullscreen API on the page (the embed code allows it); it becomes **Exit full screen**. Where full screen isn't allowed (an iframe without `allow="fullscreen"`, iPhone Safari), it opens the full app in a new tab.
  - Everything else works as in View mode: measuring, tabs, split view, callout cards, pins, notes, saved views.
- **Copy embed code:** the Share panel's **Embed in a web page** tile now copies `<iframe src="…?embed#1.<payload>" title="<link title>" width="100%" height="480" style="border:0" allow="fullscreen" loading="lazy"></iframe>` (it used to copy an HTML link). It needs the Browser only tier, as before. Linked files (M13) with relative links load from beside the PartView page the iframe points to.
- **Home page:** the "Try it on a real part" demo is the embed view of the flange and its PDF (linked from `test-parts/`), loaded when the visitor clicks. `tools/make-home-embed.mjs` makes its link with the real app (two measured callouts pinned on the print, opens on the print).
- **Not done:** the password prompt in the embed waits for M6.
- **Tests:**
  - `tests/e2e/embed.spec.ts`: the plan test. The author copies the embed code; it's pasted into a blog page on the same site; the viewer loads the part in the page with the compact toolbar and no author tools; the new-tab link is the full app; Open full screen and Exit full screen work. Phone: the embed view keeps the compact toolbar.
  - `tests/unit/embed.test.ts`: the `?embed` address, the full-app address and the iframe code.
  - `share.spec.ts`: the Embed tile's copied text is now the iframe (that test runs only with `E2E_TARGET=hosted`).

## Opens side by side (user request, 2026-12-13)

- **Opens on** (Author mode) adds "3D model + <print>, side by side" for each print when there is a model. The link, HTML file or embed then opens in split view with that print beside the model (stacked on phones). Choosing it switches the author's own view to split straight away.
- **Manifest:** `defaultSplit: true` next to `defaultView` (a print id). It's written only with a print as the opening view; older apps ignore it and open on the print alone. Closing the print or the model clears it.
- **Home page demo:** opens side by side (`tools/make-home-embed.mjs`).
- **Tests:** `codec.test.ts` (kept only with a print, absent from older packages); `embed.spec.ts` (the author picks it, the embed opens in split view with the PDF beside the model).

## Embed polish and the home page's blog example (2026-12-13)

- **Compact overlay in embeds:** inside `?embed` the view cube is smaller, Section, Fit and Display are icon-only, the projection toggle is slim, and callout cards are one slim row (the phone style). At the embed code's 480 px height with model and print side by side, they no longer cover the part. (The Display button's text is now a `btn-label` span.)
- **Home page "Put a part in your blog post":** three steps, the embed code exactly as Share → Embed in a web page copies it (pointed at the live site), and a mock blog post with that embed in it at its real 480 px height, loaded on click. `tools/make-home-embed.mjs` copies the code from the real Share panel.
- **Demo balloons:** callout 1 sits above its feature and callout 2 below, in 3D and on the print (owner request).

## Download Files in the header (owner request, 2026-12-14)

- The Files panel opens from a full-size **Download Files** button in the header, in Author and View mode, whenever a file is open. On phones it keeps its words; the other header buttons stay icon-only.
- The small icon button left the file card. Before any file is open, the empty card keeps it in Author mode, for Add by URL.
- The panel's open state lives outside the buttons (`FilesPanelHost` in the header), so adding the first file by URL no longer closes the panel when the empty card's button is swapped for the header's.
- Home page: "Go to app" is now "Open PartView".
- Tests: `linked.spec.ts` and `display.spec.ts`, desktop and phone.

## Home page: back to the plain embed (owner request, 2026-12-14)

- The "Put a part in your blog post" section (steps, the copied code block, the mock blog post) made the page look buggy. It's back to "Try it on a real part" with just the embed, as before, keeping the side-by-side view and the balloons set apart.
- `tools/make-home-embed.mjs` now writes only the embed link.

## Home page pictures: real machined parts (owner request, 2026-12-14)

- The top picture shows the NIST PMI test model FTC 10 (a machined housing, 214 faces) with three callouts taken from its NIST drawing, the drawing beside it on page 2 (the view of the ribbed side), each callout pinned on it. The section picture cuts the same housing; the drawing picture uses a machined link from the Seeed reBot arm.
- Files and sources: `test-files/showcase/` with `SOURCES.md` (NIST: free to use, credit asked, no NIST logo in promotion; reBot: CERN-OHL-W-2.0). Both STEP files were only rotated (owner's orientation), with OpenCascade.
- Both parts are in the Test parts menu, under Showcase (home page). The home page footer and the README credit them.
- `tools/site-shots.mjs` makes all the pictures; the top one is now `assets/author-view.jpg`.

## Model only (owner request, 2026-12-14)

- **Display → Show only the model** hides everything but the 3D model, its zero marker and the view cube: the header, tabs, tool strip, result card, callout cards and balloons, Section/Fit/Display/projection controls, the file label, the grid and its arrows, picks, dimension lines and kept points. A print tab or split view gives way to the model alone.
- Taps and hover pick nothing; dragging still turns the part, and the view cube still works.
- The way back: Escape, or **Exit model only** at the bottom left, which shows while the pointer moves (or after a tap) and fades after 2.5 s.
- Session only (`state.showcase`, `showcase/set`), never packaged. The viewer's `setShowcase` hides its helper, overlay, hover, highlight and dimension groups and the kept points.
- Tests: `tests/e2e/showcase.spec.ts` (desktop and phone); `display.spec.ts` still passes.
- **Saved in shares** (owner request, same day): Share has **Open in model only**, with what it does spelled out. Ticked, the link, HTML file and embed open in model only (manifest `showcase: true`, written only when ticked; older packages open as before). Anyone opening it can still press Esc or Exit model only. A part opened that way keeps the choice when shared again; closing the model clears it.
- Tests: `codec.test.ts` (the field round-trips, nothing written without it) and a second `showcase.spec.ts` test (share with the box ticked, open the link, exit). `share.spec.ts` "share the cube" fails before and after this change: it still expects the `file://` warning, but e2e serves the single file over http since M13.

## Renamed to Portable Parts (owner, 2026-12-14)

- PartView is now **Portable Parts** ("PartView" is used by an existing phone app). Its open file format is the **Portable Part Format**. Domains: **portable.parts** and **cloud.portable.parts** (the cloud service, still to be built).
- App name, header brand ("Portable Parts (free forever)"), page titles, home page, README, CLAUDE.md, the PDF producer field, the media-session title and user-facing messages all use the new name. Messages that called a shared file "this PartView" now say "this file".
- File endings: exports end in **`.ppart.html`**. `exportFileName` strips an old `.PartView.html` ending too. The site's app is `PortableParts.ppart.html`; `PartView.PartView.html` is now a small redirect page that keeps the query and fragment, so links and embeds made before the rename still open.
- Example URLs point at `portable.parts`; the GitHub repo is renamed to `PortableParts`.
- Home page pictures retaken with the new name.
- Tests: `share.test.ts` (new and old endings), `embed.test.ts`; e2e `brand`, `embed`, `export`, `linked` (desktop) and `brand`, `embed`, `export` (phone). Earlier history in this file keeps the old name.
- Cloudflare tooling: the `cf` CLI (installed globally, not a project dependency) is used for the Cloudflare work, as Cloudflare now recommends for new projects. Wrangler was added the same day and removed again.
- **Home page and README reworded** (owner: a find-and-replace of the name isn't enough). The copy is now about making and sending a *Portable Part*: "Make a Portable Part" buttons, "Open a real Portable Part" demo, "Make one in three steps", "Your part, anywhere. Free forever." A new section introduces the **Portable Part Format (PPF)**: "What PDF did for documents, PPF does for parts", with It opens itself / Everything inside / Open, and yours. "Open file format" joins the facts list.
- Licence: **Apache 2.0** (owner, 2026-12-14). `LICENSE` (standard text), `NOTICE` (copyright "The Portable Parts authors"; the name and logo are not licensed), `THIRD_PARTY_NOTICES.md` and `licenses/` (MIT, Apache-2.0, LGPL-2.1 for the OpenCascade build, OFL-1.1 for Lexend). `package.json` says Apache-2.0; the app HTML (and so every export) starts with a comment pointing to the licence. Still to do before calling the format open: a written PPF spec.
- **PPF spec, open-source page and Cloud** (owner, same day):
  - `docs/ppf-spec.md`: a first, editable spec of the Portable Part Format (package text, header, container, manifest, the `.ppart.html` carrier, compatibility, reserved encryption), with TODOs for refs, values, drawings and the fingerprint algorithm. Linked from the home page's format section, the footer and the README.
  - `site-src/open-source.html`: the licence and every bundled library with its licence text (`make-site` copies `LICENSE`, `NOTICE` and `licenses/` into `site/licenses/`). Linked from the footer, with the spec, the source code and the licence.
  - Home page: a **Portable Parts Cloud** section ("Coming soon": share with one link, kept out of search engines; private parts; password encryption on your device; edit any time) with a button to `https://cloud.portable.parts/`, and a **Cloud** link in the header on every screen size. The header nav is trimmed to Try it, Features, The format, Host it yourself, and its items no longer wrap.
  - `cloud.portable.parts` doesn't exist yet: the Cloud links won't open until the domain and service are set up.

## Deployed to Cloudflare Pages at portable.parts (owner, 2026-12-14)

- Cloudflare Pages project **`portableparts`** (`portableparts.pages.dev`), with custom domains **portable.parts** and **www.portable.parts**; proxied CNAMEs to `portableparts.pages.dev` in the `portable.parts` zone. Set up with the `cf` CLI.
- `.github/workflows/pages.yml` became **`deploy.yml`**: one build, then two jobs. `cloudflare` deploys `site/` with `cloudflare/wrangler-action@v3` (`pages deploy site --project-name=portableparts --branch=main`); `github-pages` publishes `redirect-site/` (from `scripts/make-redirect-site.mjs`), pages that forward any `airfield20.github.io/PortableParts/<page>` to `https://portable.parts/<page>` with the query and fragment, so shared part links keep working.
- Secrets: `CLOUDFLARE_API_TOKEN` (an account-owned token named "GitHub Actions: Portable Parts Pages deploy", permission Pages Write only) and the variable `CLOUDFLARE_ACCOUNT_ID`. The token was never written to the repo or printed.
- README links now point at portable.parts.
- **cloud.portable.parts coming-soon page** (owner, 2026-12-14): `cloud-site/index.html`, deployed by `deploy.yml`'s `cloud-coming-soon` job to the Cloudflare Pages project `portableparts-cloud` (custom domain `cloud.portable.parts`, proxied CNAME). It describes the Cloud and links to the free app. The cloud Worker replaces it in Phase 1 of `plan/Portable Parts Cloud - Plan.md`.
- **No analytics on the viewer** (owner, 2026-12-14): Cloudflare injects Web Analytics into proxied HTML by default. `site-src/_headers` sends `Cache-Control: no-transform` for `/PortableParts.ppart*` and `/PartView.PartView*`, which stops the injection on the app; the cloud Worker does the same for part pages (`viewerHtml()`), while its sign-in and My parts pages allow the script in their security policy.
- **Portable Parts Cloud, Phase 1 finished** (2026-12-14): `.github/workflows/cloud.yml` type-checks, tests, applies D1 migrations and deploys the Worker (`cloud/`) on every push to `main` that changes `cloud/`, using a separate Cloudflare token (`CLOUDFLARE_WORKERS_TOKEN`: Workers, D1, R2 and email-address read on the account; routes, zone read and DNS on portable.parts) and the sign-up code secret `CLOUD_SIGNUP_CODE`. Live at cloud-staging.portable.parts: temporary sign-in, My parts, R2 with the 9.5 GB cap, daily storage alert emails.

## Portable Parts Cloud, Phase 2: uploads (owner, 2026-12-14)

- **Architecture change:** cloud screens on Pages (`cloud-web/`, `npm run build:cloud`), Worker only on `/api/*`, R2 stores package bytes only (stored HTML would allow malicious uploads).
- **API** (`cloud/src/index.ts`): `/api/me`, `/api/auth/*`, `/api/parts` (list, upload bytes with `X-Title`, `X-Visibility`, `X-Content-Key`), `/api/parts/lookup`, `/api/parts/:id` (details, PATCH, DELETE), `/api/parts/:id/package`. CORS only for portable.parts and the cloud hosts, with credentials; changes need an allowed `Origin`. Uploads check the package header, the plan's part size and storage, and the 9.5 GB R2 cap; free parts expire 90 days after upload. Plans in `cloud/src/plans.ts`. Migration 0003 adds `parts.content_key`.
- **App** (`src/cloud/`, `src/ui/Cloud.tsx`): header **Upload to Cloud** / **In your Cloud** when signed in (only on portable.parts and the cloud hosts); the upload dialog (title, private/public, plan note, per-type limits) packs the open part with linked files inside; the Share panel ends with a cloud advert when signed out. `/p/<id>` on the cloud opens the part's package.
- **My parts** (`cloud-web/parts.tsx`): list, storage bar, copy link, make public/private, delete; **Upload** button and drag-and-drop bring up the upload card for one `.ppart.html` or loose STEP and print files (packed into a Portable Part first).
- **Codec:** decompression stops past 1 GB (`MAX_UNPACKED`), for deflate-raw and Brotli (streaming).
- **Abuse:** the zone rate-limiting rule now covers `/api/auth/*` and `/api/parts*`.
- **Tests:** `cloud/test/cloud.test.ts` (9, API), `tests/unit/bomb.test.ts`, `tests/unit/cloudpack.test.ts`, `tests/e2e/cloud.spec.ts` (mocked cloud; desktop and phone). `share.spec.ts` "share the cube" still fails on the old `file://` expectation, as before.

## Cloud Phase 2 follow-up (2026-12-14)

- The Cloud build generates the single-file viewer and serves its export template at `/viewer-template.bin`. Both Share → HTML file and My parts → Download use that template. The codec worker checks for the template marker before saving. My parts preserves the stored package and uses the Cloud title for the filename.
- New Share links open at `/viewer#1.…`. Older `/p/<id>#1.…` links open the package in the fragment. Plain `/p/<id>` links still load the saved part. Share hides the previous package while edits are being packed.
- My parts reads the embedded package past the inline exporter and HTML comment. It checks unpacked file sizes against the same plan limits used for loose files and app uploads.
- Run `npm run build:cloud` before the Cloud browser tests to include the offline export and edited-link regression in `tests/e2e/cloud.spec.ts`. The upload regressions are in `tests/unit/cloudpack.test.ts`.
- My parts uses matching blue 46 px buttons for Upload and Make a Portable Part. They share a row when space allows and stack at full width on narrow phones.

## Cloud preview hostname

- The invite-only preview uses `cloud.portable.parts`. The Cloud workflow deploys the Worker route first, then publishes the same Pages build on the primary and staging hostnames. The main site workflow no longer publishes the placeholder page.
- Both hostnames use the existing D1 database and R2 bucket. Account credentials, part IDs, and old staging links continue to work. Sign in again on the primary hostname because session cookies are scoped to the hostname.

- Staging was subsequently retired. The Worker route, Pages deployment workflow, and app now use only `cloud.portable.parts`. For an old staging part URL, use the same path on the primary hostname.

## My parts projects and thumbnails

- Owners can create project folders, expand or collapse them, and move parts into a folder from the part editor or upload dialog. The edit icons open name and privacy settings. Each part row has Share and Download icons.
- A private folder restricts access to all its parts. A public folder uses each part’s own setting. The Worker checks both settings when serving a part, and moving or renaming a part preserves its link. Migration 0004 leaves existing parts unfiled.
- The browser renders a thumbnail during upload from the STEP model or a supported print. The Worker validates JPEG dimensions and size and stores the owner-only preview in D1 using migration 0005. Thumbnails are capped at 512 × 512 pixels and 48 KiB. My parts enlarges thumbnails on hover or keyboard focus. Encrypted parts omit thumbnails.

## Cloud editing, sharing, and branding

- My parts uses matching button heights and the folder-plus icon above the list. The row Share action uses the connected-circle icon and opens a choice between a viewer link and a complete file. Complete export embeds reachable, unchanged linked files. The separate Download action exports the stored package.
- Part names in My parts request Author mode. The viewer verifies ownership before applying that mode. Share links and exported files open in View mode.
- The edit dialog confirms privacy changes before applying them. Owners can delete parts and folders after an additional permanent-deletion confirmation. Folder deletion moves its parts to the main list in one database transaction and keeps private parts private, including parts whose privacy came from the folder.
- Migration 0006 stores default branding for accounts and optional project overrides. Loose-file uploads and drafts started with Make a Portable Part use the selected project's branding or the account defaults. The existing package format carries the title, icon, and theme. Existing Portable Part uploads preserve their own branding.

## GitHub Pages retired (owner, 2026-12-15)

- The owner unpublished the GitHub Pages site. `deploy.yml` no longer builds or publishes the forwarding pages (the `github-pages` job, the Pages permissions and `scripts/make-redirect-site.mjs` are gone), so it can't fail on a disabled Pages site. Old `airfield20.github.io/PortableParts/…` links no longer forward.
- CLAUDE.md: the abuse-protection notes now describe the live setup (Worker route on `cloud.portable.parts/api/*`; zone rule on `/api/auth/*` and `/api/parts*`).

## Cloud share-link previews (owner, 2026-12-15)

- Pasting a public part's link (`cloud.portable.parts/p/<id>`) into WhatsApp, Slack or other messaging apps shows the part's name and its generated thumbnail. Those apps fetch the page without running JavaScript, so the Worker now also takes `/p/*` (owner chose the Worker over a Pages Function or static pages): it fetches the unchanged viewer page from Pages and inserts Open Graph and Twitter card tags (`og:title`, `og:description`, `og:image`, `twitter:card` summary) and a page title. Private, expired, deleted and missing parts get a generic "Portable Parts" preview. The page keeps Pages' `no-transform` header (no analytics on the viewer).
- `/api/parts/<id>/thumbnail` is now public for parts anyone may open (cached 5 minutes), and stays owner-only (`private, no-store`) for private parts and never served for encrypted ones.
- Each share-link visit now uses one more Worker request (3 instead of 2); a preview fetch uses 2 (page and thumbnail).
- Stored branding that doesn't parse now counts as no branding instead of breaking `/api/me` and `/api/parts`.
- Tests (`cloud/test/cloud.test.ts`): previews for public, private and missing parts (with title escaping); public and private thumbnails; corrupted branding.

## Project branding on existing parts; preview titles; My parts on wide screens (owner, 2026-12-15)

- **Project branding wins** over a part's own (owner's choice). Branding was only applied when a part was created, so parts already in a project kept the branding baked into their package. Now a part's details (`GET /api/parts/<id>`) include its project's branding (when the project has its own) and name; the Cloud viewer applies that branding after opening the package, and My parts downloads re-pack with it (`brandedCloudFragment`, and `completeCloudFragment` with a brand). Parts outside a project, or in a project without its own branding, keep their own.
- **Link preview titles:** "Project - Part" for a part in a project, otherwise the part's name.
- **My parts layout:** on screens 1,200 px and wider the page is up to 1,680 px wide with the parts list on the left and a sticky sidebar of cards (Storage, an Add parts drop box that also opens the file picker, Branding). Narrower screens show the cards above the list; phones hide the drop box. Dates, sizes, access and headings stay on one line; the part name takes the remaining width.
- **Thumbnail hover:** the thumbnail now floats larger (scaled, over the page) instead of growing inside the table, so columns and the action buttons no longer move under the pointer; the action buttons never wrap on desktop.
- Tests: Worker test for project branding and the "Project - Part" preview (16 Worker tests); Cloud e2e on desktop and phone (5 each).

## Projects have no privacy setting (owner, 2026-12-15)

- The owner found that a part set to Public inside a private project still showed (and acted) as private. Decision: projects have no privacy of their own; each part's setting decides who can open it.
- Worker: `visiblePart` checks only the part's own visibility; folder JSON no longer carries `visibility` (the D1 column stays, unused); `PATCH /api/folders/:id` with `allParts: "public" | "private"` sets every part in the project at once; deleting a project unfiles its parts without changing their privacy.
- My parts: the project dialog replaces its Privacy menu with **Make all public** and **Make all private** (each confirmed); the project row shows how many of its parts are public; the upload form's private-folder hint is gone.
- Existing data: parts already set to Public inside a private project (Panel, Cartridge Panels - Aluminum Support2) become openable by link once this deploys.
- Tests: the Worker project test was rewritten for the new rules (16 Worker tests); Cloud e2e desktop 5/5, phone 5/5 (one phone run stalled in the share/export test and passed alone in 9 s; it has stalled once before).

## Share links carry a version tag (owner, 2026-12-15)

- WhatsApp and Slack cache a link's preview by its exact text. Links first posted while a part was private (or while Bot Fight Mode blocked the fetchers) kept a blank preview; adding `?1` worked. Now every Cloud part link is `/p/<id>?v=<tag>`, where the tag is the part's last change (`updated_at` in seconds, base 36). Renaming, a privacy change, moving to another project, or a new file gives a new link and a fresh preview. The tag is ignored when the link opens; plain `/p/<id>` links keep working.
- Built in the Worker (`shareLink`, used for upload and lookup results) and My parts (`viewerLink`, used by Share and complete downloads).
- Not covered: renaming a project changes its parts' preview title ("Project - Part") without changing their links.
- Tests: Worker 17 (tagged link format, tagged link previews); Cloud e2e desktop and phone 5/5.

## New Portable Parts logo; white thumbnails; leftward hover preview (owner, 2026-12-15)

- **Logo:** the owner's render (`tools/logo/portable-parts-logo-source.png`) replaces the cube everywhere. `tools/logo/make_logo.py` cuts it out of its grid background (border flood fill, keep the piece connected to the centre, an opening to drop grid lines touching the edge, a 1 px trim for the light rim, a soft edge) and writes `site-src/assets/` `logo.webp` (page headers), `logo.png` (README), `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` (white tile, iOS), `favicon.ico` (16/32/48), and `src/ui/logoData.ts` (inline WebP for the app's top bar and PNG tab icon, so the one-file app and exports stay offline). `/favicon.ico` is at the root of both sites; the Cloud site serves its copies under `/brand/`. `icon.svg` is gone.
- **Thumbnails:** model thumbnails render on white with a blue grid whatever the uploader's theme (`THUMBNAIL_PALETTE` in `src/cloud/thumbnail.tsx`); the shared viewer palette is saved and restored in the same task (`Viewer.currentPalette`), and the upload e2e checks both.
- **Hover preview:** My parts' thumbnail preview grows to the left from the thumbnail (scale 2.2) so it never covers the part's name; the part column has 36 px of left padding on desktop to keep it on screen.
- Tests: Cloud and brand e2e on desktop and phone. The Cloud share/export test stalls now and then in a full-file run on this machine and passes alone.

## Saved versions, daily cleanup, Cloud tab title (owner, 2026-12-15)

- **Cleanup:** deleted and expired parts used to keep their files in R2 forever, counting toward the 9.5 GB cap. The daily cron now runs `purgeParts` (`cloud/src/versions.ts`) before the storage check: expired parts, and parts deleted more than 30 days ago (plan §4), lose their R2 objects (one bulk delete per 1,000 keys), versions, thumbnails and rows, 200 parts per run. Files go first, so a stopped run is retried the next day.
- **Phase 3, saving edits:** `PUT /api/parts/<id>` (owner, same checks as an upload) stores a new version `parts/<id>/v<n>.ppart`, makes it current, and replaces the thumbnail. Link, privacy, project and expiry are unchanged. `pruneVersions` keeps the current version, versions kept permanently, and the newest others up to the plan's `versions` (free 1, Pro 10). `GET /api/parts/<id>/versions` lists them; `POST …/versions/<n>/restore` makes one current; `POST …/versions/<n>/keep {keep}` (Pro) keeps one permanently. Storage use (`usedBytes`) now sums kept versions.
- **Viewer:** for the owner's Cloud part in Author mode, the header shows **Save to Cloud** (`SaveToCloud` in `src/ui/Cloud.tsx`), enabled once the manifest differs from what was loaded; leaving with unsaved edits asks first. When the project's branding is shown, the part's own branding is what gets saved (`src/cloud/current.ts` keeps both).
- **My parts:** the part's edit dialog has a **Versions** section with Restore and, on Pro, Keep permanently.
- **Tab title:** a Cloud part names the tab "Project - Part", or the part's name outside a project (`cloudTabTitle`). The standalone app keeps "3D Model … View - <name>".
- Not covered yet: a restored version keeps the latest thumbnail; renaming a project doesn't change its parts' links (previews).
- Tests: Worker 20 (save, free/Pro retention, keep, restore, storage use, cleanup); Cloud e2e on desktop and phone, including the save flow and tab title; app title tests.

## Autosave for Cloud parts (owner, 2026-12-15)

- Replaces the Save to Cloud button. The owner's Cloud part in Author mode saves 10 seconds after the last edit (each edit restarts the wait) and at once when the tab is hidden; a failed save shows "Not saved · Retry" and tries again after 30 seconds; leaving with unsaved edits or a save in progress asks first. The header shows a status: Unsaved changes, Saving…, Saved (icon only on phones).
- Each page load is one editing session (`X-Save-Session`, a random id). The Worker updates the current version in place when it came from the same session and isn't kept permanently; otherwise it starts a new version. So the history holds one version per editing session (migration 0007 adds `versions.session`).
- The thumbnail is sent with the first save of a session only.
- Owner's reasons weighed: each save re-uploads the whole package (slow for large parts on a phone); sessions keep Pro's 10 versions meaningful; people with the link see the latest save.
- Tests: Worker 21 (in-place updates per session, new session, kept versions untouched); Cloud e2e desktop and phone (timer save, hidden-tab save, same session, thumbnail once).

## Newer-version notice, search and sort, download all, delete account (owner, 2026-12-15)

- **"A newer version exists":** My parts downloads (plain and complete, and Download all) stamp `manifest.cloud = { url, sha }` (the part's `/p/<id>` link and the stored version's SHA-256, from the part's details, which now include `sha`). `parseManifest` keeps it only for `https://cloud.portable.parts/p/<22 chars>` and a 64-hex SHA. When such a copy opens online off the Cloud's pages, `useNewerInCloud` calls `newerInCloud` (`src/cloud/latest.ts`): `GET /api/parts/<id>/latest` without cookies or referrer; the Worker answers `{ sha }` for public parts only (CORS `*`, rate-limited, nothing logged), 404 otherwise. A different SHA shows an info notice with an **Open the latest** link (notices can now carry a link). Documented in `docs/ppf-spec.md`.
- **Search and sort:** a search box filters by part name or project name (a matching project shows all its parts; projects open while searching; "No parts or projects match"); sort by newest, name or largest, remembered in localStorage (a Cloud service page, not the viewer).
- **Download all parts:** `exportAllParts` builds each part's `.ppart.html` (project branding applied, linked files stay links) and zips them with a folder per project (`src/cloud/zip.ts`: stored entries, UTF-8 names, CRC-32 computed in 8 MB slices, entries kept as Blobs, refuses past 4 GB). The card shows the estimate (about 13 MB per part for the offline viewer, plus the part).
- **Delete account:** `DELETE /api/me` with the password (rate-limited like sign-in) deletes every version's R2 object, then versions, thumbnails, parts, projects, sessions and the user in one batch, and clears the cookie. The dialog names what goes and suggests Download all first.
- Tests: Worker 23 (latest from Origin null, private 404, account deletion); unit (manifest.cloud parsing, newerInCloud, zip read back by Python's zipfile); Cloud e2e desktop and phone 7/7 (search, sort, zip contents, wrong and right password).

## Orbit around the point under the cursor (owner, 2026-12-15)

- A drag that starts on the model (left button without Ctrl/Shift/Cmd, or one finger) turns the view around the visible model point under the pointer (`Viewer.pickPivot`, capture-phase `pointerdown`, using `firstHit`, so a section's cut face counts and cut-away parts don't). A drag that starts off the model turns around the orbit target as before.
- How: OrbitControls still does the turn; `controls.update` is wrapped (it also runs from OrbitControls' own pointer handlers), and after each update `turnAroundPivot` shifts camera and target by (P − T) − R(P − T), where R is the change in the camera's orientation. That is the same turn about P, so P stays on the same pixel; pan and zoom leave the orientation alone and pass through. Damping keeps turning around P after release. Setting a view (view cube, fit, restore) clears the pivot. Drawing viewers have no orbit and are unaffected.
- Tests: `pick.spec.ts` (the pivot stays within 1.5 px of where the drag started; off the model, the target doesn't move).

## Sign-in with WorkOS AuthKit (owner, 2026-12-15)

- Replaces the temporary username and password. Owner's choices: wipe as planned (migration 0008 deletes every part, project, version, thumbnail, session and account, and recreates `users` with `workos_id`, `email`, `name`; no passwords anywhere), keep the invitation code for new accounts until launch, remove password sign-in.
- Flow: the sign-in page (`cloud-web/login.tsx`) posts a plain form to `POST /api/auth/start` (with `invite` for a new account). The Worker checks the code (rate-limited by `AUTH_LIMIT`), stores a random state's SHA-256 in `auth_states` (10 minutes, invite flag), sets `pp_auth_state` (HttpOnly, Path=/api/auth) and redirects 303 to `https://api.workos.com/user_management/authorize` (`provider=authkit`, `screen_hint` sign-up or sign-in). `GET /api/auth/callback` requires the state to match the cookie and to be unused and fresh (deleted on use), exchanges the code (`POST /user_management/authenticate`, `grant_type=authorization_code`, API key as `client_secret`, the visitor's IP and user agent), then signs in the account with that WorkOS ID (email and name refreshed) or creates it only if the state carried a valid code. Problems go back to `/login?error=invite|invite-needed|expired|signin|busy|unavailable`, which the page explains.
- No SDK: two documented HTTP calls (`cloud/src/workos.ts`); the API key never leaves the Worker. Without the WorkOS secrets, sign-in reports "isn't available".
- Sessions: our own cookie, 90 days, renewed when under 80 days remain (at most one write every 10 days of use); the cookie itself lasts 400 days and the stored expiry decides. WorkOS bills by users who sign in during a month, so returning users rarely count.
- `/api/me` adds `email`; `username` is now the display name (WorkOS name, else email). Delete account is confirmed by typing the account's email.
- Daily cron: `sweepOrphans` deletes R2 files that no version points to, once over a day old (clears the wiped parts' files, and any left by a failed write).
- Tests: Worker 26 (authorize URL and state cookie, account only with the code, reuse on sign-in, stranger sent back for a code, missing/mismatched/reused/expired state, rejected code, session renewal and expiry, other sites refused, code-guess rate limit, email-confirmed deletion, orphan sweep), with WorkOS's code exchange faked in `fetch`. Cloud e2e desktop and phone (sign-in page round trip with a stand-in Worker; Delete account by email).
- Fix after going live: the sign-in button did nothing because the screens' CSP had `form-action 'self'`, and Chrome blocks a form's redirect to another site under it. `form-action` now also allows `https://api.workos.com https://portable-parts.authkit.app` (exactly that address, owner); the e2e test checks the built `_headers`.
- WorkOS setup done through the WorkOS MCP server (Production): redirect URI, email codes on (passwords off), application and project named Portable Parts, AuthKit at portable-parts.authkit.app (free subdomain, set by the owner), branding (logo icon, favicon, the Cloud's blue #1e4bff, light theme).

## Open sign-ups, with an email per new account (owner, 2026-12-15)

- The invitation code is gone: anyone who signs in through WorkOS gets an account. `SIGNUP_CODE` is no longer a binding (the secret is deleted from the Worker); `auth_states.invite` is left unused.
- Each new account emails the owner ("New Portable Parts sign-up: <email>", with name, time and the account count) through the `ALERTS` send-email binding, from alerts@portable.parts to the owner's verified address. A failed email is logged and never blocks the sign-in. A first sign-in racing another for the same WorkOS user keeps one account (`ON CONFLICT(workos_id) DO NOTHING`).
- The sign-in page has **Sign in** and **Create account** (posts `signup=1`, so WorkOS opens its sign-up screen). The buttons are disabled a tick after submit, since a disabled submit button's value is left out of the form.
- Tests: Worker 26 (account on first sign-in, one email, none on return, a failed email still signs in, start rate limit); Cloud e2e desktop and phone.

## Portable Parts Cloud landing page (owner, 2026-12-15)

- `site-src/cloud.html`, served at portable.parts/cloud (indexed, unlike cloud.portable.parts): the home page's styles and layout; a Beta badge and a beta notice ("will change a lot"); what the Cloud does (links that open anywhere, autosave under one link, copies that know they're old, projects, branding, search, never locked in); how it works; plans (Free, and Pro marked Coming soon with its price; a comparison table from `cloud/src/plans.ts`); privacy points; questions; support@portable.parts.
- Screenshots by `tools/cloud-shots.mjs`: each sample STEP is uploaded through the app to a stand-in Cloud so the thumbnails are the app's own; then My parts (1440 wide) and a shared part on a phone in View mode with a measured radius.
- The home page's Cloud link and Cloud section point to the page; My parts sends signed-out visitors there instead of to Sign in.
- Checked: desktop and phone render with no sideways scrolling and no wrapped buttons; local links resolve.

## Warning before free files are deleted (owner, 2026-12-15)

- The plan's reminder email 7 days before deletion needs Cloudflare Email Sending to users' addresses, which requires Workers Paid ($5 a month; the free plan only delivers to verified addresses). The owner chose an in-app warning instead.
- My parts: a red warning above everything (first on phones too) when any part expires within 7 days: how many, why, each part with its date ("tomorrow", "in 5 days"), and **Download it** (the part's file) or **Download these N** (a zip, "Portable Parts - parts due for deletion.zip"). Those rows' Deleted on dates are red with the countdown on a second line.
- The landing page's 90-day answer mentions the warning.
- Tests: Cloud e2e desktop and phone (warning text, red date, the download's file name).

## Small HTML file, and making Portable Parts from AI assistants (owner, 2026-12-15)

- Why: ChatGPT made a correct `.ppart.html`, but its side panel won't preview files over 10 MiB, and the offline file is about 13 MB because the viewer (with OpenCascade) is inside. The owner wanted a choice: the offline file, or a lightweight file that uses portable.parts for the viewer.
- **Small HTML file** (Share panel tile beside HTML file; `src/share/smallExport.ts`): the package block plus a full-window frame of `https://portable.parts/PortableParts.ppart.html?host=1`. The viewer (`src/boot/host.ts`) posts `ppart:ready` to its parent; the page answers with `ppart:package` (postMessage to portable.parts only), and also sends it on the frame's `load`. The viewer accepts only the first package and only from its parent; it never touches a server. Without internet the cover explains after 20 seconds. Spec §6.1.
- Gotchas found on the way: a `hidden` frame gets no animation frames, so the viewer listens at startup and the frame stays laid out under the cover; `finalize-single` refuses `<!--` inside the app's script.
- **For AI assistants:** `portable.parts/llms.txt` tells them to build the part with `portable.parts/tools/make-ppart.py` (standard-library Python, raw deflate codec 0) instead of uploading into the app. It writes the small file, a link, and with `--offline` the full file.
- Tests: unit (small file escaping and refusal; the script's small file is byte-identical to the app's; its package unpacks to the exact STEP and PDF); e2e desktop and phone (Share → Small HTML file opens in its frame from a file:// page; the script's link, small file and offline file each open the part in View mode).
- Not verified: whether ChatGPT's or Claude's side panels allow the framed portable.parts page. If they block frames, the link still works.
- Owner, same day: the lightweight file is the **web file**, named `<name>.web.ppart.html` so the name says it needs internet (the Share tile is **Web HTML file**). Offline files keep `.ppart.html` and stay the default: make the web file only when the part should show in a chat window. `make-ppart.py` follows the rule (offline by default, downloading the viewer or taking `--viewer`; `--web` for the web file; always prints the link), and llms.txt explains when to use which and the offline file's limits (about 13 MB, can't be viewed in a chat window).
- **Web file rebuilt without a frame** (owner, same day): ChatGPT's side panel blocks frames but shows self-contained files under 10 MiB. The web file is now the **web viewer** plus the part: the single-file viewer without its four big pieces (Brotli decoder, OpenCascade, pdf.js and its worker, dxf-parser), about 1 MB instead of 13 MB. `vite build --mode web` (+ `finalize-single.mjs --web`, whose CSP also allows blob: scripts) writes `dist-web/viewer.html` and `dist-web/pieces/` (names carry the SHA-256; WASM stored gzip-compressed); `make-site.mjs` publishes them at portable.parts/web/ with `web/offline-viewer.html` (for saving offline copies from a web file). `src/web/pieces.ts` downloads a piece only from portable.parts (owner: never a CDN) when first needed, checks its checksum, and retries until it works (growing wait, the browser's online event, a Try again button in the notice). The engine and decoder go to their workers as bytes; pdf.js and the DXF parser are imported from Blob URLs; the pdf.js worker piece is a classic IIFE worker, since module workers from Blob URLs fail in file:// pages. The offline viewer is unchanged (the web code paths are dropped from its build). Packages stay Brotli (owner).
- Share → **Web HTML file** fetches portable.parts/web/viewer and adds the package (`src/share/webExport.ts`). `make-ppart.py` downloads the matching viewer page (or takes `--viewer`) and adds the package the same way. The frame version (`smallExport.ts`, `boot/host.ts`) is gone.
- Tests: unit (the script adds the part exactly as the app does; names; package contents); e2e desktop and phone (Share → Web HTML file opens with its pieces fetched from a local portable.parts, and doesn't fetch the PDF reader for a part without PDFs; the script's offline, web and link outputs open, with the web file's PDF and DXF prints drawn by downloaded readers; a failed engine download shows Try again, then loads).


## Search engines and AI crawlers (owner, 2026-12-15)

- AI crawlers were already allowed: Cloudflare's AI bot options and Bot Fight Mode are off, and OpenAI's, Anthropic's, Perplexity's and Google's crawler user agents all get the pages.
- Found: portable.parts had no robots.txt, and Pages answered every unknown address (robots.txt included) with the home page and HTTP 200. Added `site-src/robots.txt` (everyone welcome, AI crawlers named, sitemap) and `site-src/404.html` (Pages serves it with 404).
- `make-site.mjs` writes `sitemap.xml` (home, cloud, open-source, the app, dated each build) and adds schema.org FAQPage data to the Cloud page, made from its visible questions so they always match.
- Page heads (no visible change): search descriptions with the words people search for, canonical addresses (the short forms Pages serves: /, /cloud, /open-source), Open Graph and Twitter card tags with the screenshots, and schema.org data (SoftwareApplication for the home page, WebApplication with the free offer for the Cloud page). The app page has a description.
- Deploy pings IndexNow (Bing and others) with the sitemap's pages; the key file `site-src/64dff19feae5c66bb67edf9af15aa56a.txt` is public by design. The step can't fail a deploy.
- Visible changes (titles, wording, a questions section) are proposed to the owner, not made.
- Visible changes the owner approved (same day): the home page's title says "one free file" ("Portable Parts: view and share STEP files with their prints in one free file that opens in any browser"); a section "Open it where you work" (view 3D and 2D files, STEP included, with more 3D types coming; embed them; view models in ChatGPT or Claude); a Questions section on the home page (Questions in its menu); and a page for STEP-viewer searches, `site-src/step-viewer.html` (portable.parts/step-viewer: open a STEP file in your browser, what you can do, how, questions), linked from the home page's footer and in the sitemap. The FAQPage data covers every page with questions.
- `tools/load-times.mjs` measures each page's first and largest paint, load and bytes, on desktop and on a phone with slow 4G and a 4× slower CPU (local site/ or a live URL). Locally the website pages load in under 0.5 s on desktop and 0.35–4.6 s on the throttled phone; the app (13 MB) took 64 s on the throttled phone before anything showed.

## Setting the zero moves the STEP file's zero (owner, 2026-12-15)

- The owner chose to change the STEP inside the part (not a separate download). `src/zero/moveZero.ts` `setZero` (both places that set the zero: the Zero tool's Set zero, and the box-corner list) shifts the STEP text (`src/zero/stepShift.ts`), opens the moved file and checks it has the same faces, edges and surface types and a box moved by exactly the zero's offset, then replaces the file and dispatches `zero/moved`, which moves callout anchors, views and pick points, saved and opening views, kept points, the session zero and the section plane, sets the zero to 0,0,0 and bumps `modelRev` so the 3D view shows the moved model with the camera where it was.
- The shift: every 3D CARTESIAN_POINT, in the file's own length unit, written as STEP reals; the rest of the file is byte for byte the same (colours, names, PMI, entity order, so faces and edges keep their numbers). Kept as they are: 2D (pcurve) points, and a representation's own coordinate system (an AXIS2_PLACEMENT_3D listed as an item of a *REPRESENTATION): OpenCascade applies it to the shape, and shifting it moved the bracket twice. Bytes are read one character per byte (TextDecoder('latin1') is windows-1252 in browsers).
- Kept as a setting, with a notice: linked STEPs (the file lives at its link), assemblies (not supported yet; their top-level placements would need moving), unknown length units, files with no points, or a moved file that fails the check.
- Tests: unit (STEP reals; units; 2D points, quoted names and other entities untouched; six test files: geometry moved by exactly the shift, only the representation frames kept, everything else byte for byte; the bracket's frame point; assemblies recognised; the store moves callouts, views, kept points, the section and the zero). e2e desktop and phone: the inch bracket's zero to its box centre (box moved by exactly the centre, faces and edges kept, zero 0,0,0, the exported STEP still in inches with every point shifted), the coloured block keeps its colours, an assembly keeps its zero with a notice. Existing zero tests use linked test parts, so they keep the zero as a setting.

## Moving an assembly's zero (owner, 2026-12-16)

- An assembly stores each part once, in its own coordinates, and places it with an `ITEM_DEFINED_TRANSFORMATION` per use, so shifting every point would move parts twice and break reused parts. `shiftAssembly` (`src/zero/stepShift.ts`) instead finds the top level (a product that is a parent in `NEXT_ASSEMBLY_USAGE_OCCURRENCE` but nobody's child), its shape representations, and the `CONTEXT_DEPENDENT_SHAPE_REPRESENTATION`s of its direct children, and moves the transformation item on the top level's side (by which representation of the relationship belongs to the top level, so either writing order works). Parts and sub-assemblies inside keep every byte.
- A placement point referenced only by its placement, and a placement referenced only by those transformations and the top level's item list, is edited in place. Anything shared (OpenCascade writes one identity frame used by every representation) gets a moved copy appended to the DATA section, and the transformation points at it.
- Refused, with a notice, keeping the zero as a setting: assemblies with `MAPPED_ITEM`s, a top level with shapes of its own, and structures not recognised.
- The check before use now also compares every vertex (same count, each moved by exactly the offset), for single parts and assemblies.
- Test file `test-files/nested_assembly_mm.step` (`tools/make_nested_assembly.py`): a plate, a pin placed twice, and a turned sub-assembly holding a block and the same pin again. The moved versions of it (also with a shared placement point), `spike_mixed_mm.step` and `rebot_rotator_link.step` were read back with OpenCascade (Python): every vertex moved by exactly the shift.
- Tests: unit (top-level placements only, everything else byte for byte, sub-assembly placements kept, the shared-point copy, both refusals); e2e desktop and phone: the nested assembly's zero to its box centre, every vertex moved, no notice.
- **Mapped items (2026-12-17, owner: files come from every CAD program).** `shiftAssembly` also moves parts that the top level places with `MAPPED_ITEM` (a `REPRESENTATION_MAP` from the part's frame to a target placement): the target moves. The target is the item's last argument, also when it's written as a complex entity (`( GEOMETRIC_REPRESENTATION_ITEM() MAPPED_ITEM(map,target) REPRESENTATION_ITEM('') )`). The top level is the product nobody uses as a component (every product, in a file without occurrences), less representations that a map places, plus representations tied to it by a plain `SHAPE_REPRESENTATION_RELATIONSHIP`. A file may mix both ways. Test file `test-files/mapped_assembly_mm.step` (`tools/make_mapped_assembly.py`, from the nested assembly: the plate and pins become mapped items, the sub-assembly keeps its occurrence); OpenCascade reads it with the same vertices as the original, and its moved version with every vertex moved by exactly the shift. Writing it showed that OpenCascade treats a placement listed among the top level's items as its frame, so mapped targets mustn't be listed there (real files don't). Unit tests cover the complex form and a shared target (a moved copy, rewritten inside the complex entity); e2e opens and moves the mapped assembly on desktop and phone.
