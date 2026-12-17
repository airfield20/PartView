# Portable Parts project handover

This file is the project handover. It's read at the start of every session. It covers what Portable Parts is, how the product owner works, what's built, what's next, and how to build and test without wasting time.

Last updated: 2026-12-14.

---

## 1. What Portable Parts is

Portable Parts (free forever) was called **PartView** until 2026-12-14 and **CAD Share Viewer** before that. The npm package name `cad-share-viewer` and code names `__csvViewer` and `__csvStore` still use the original name. Its open format is the **Portable Part Format** (`.ppart.html`). A CAD designer can send a machinist a STEP model, PDF or DXF prints, images, and dimension callouts in one link or HTML file. The machinist measures the part in the browser, including on a phone at the machine.

- **portable.parts** hosts the home page, format docs, and the one-file viewer on Cloudflare Pages. Standard shares carry the Brotli-compressed package in the URL fragment or in an exported HTML file. Exports include the viewer and work offline when linked files are packed inside.
- **cloud.portable.parts** hosts the Cloud preview, open to sign-ups since 2026-12-15. The viewer, sign-in, and My parts are on Cloudflare Pages. A Worker serves the API, D1 stores accounts and metadata, and private R2 stores part packages. Sign-in is WorkOS AuthKit (email codes now; Google, Microsoft and GitHub once registered); anyone may create an account, and the owner gets an email for each new one. No passwords are stored. The old `cloud-staging.portable.parts` hostname is retired. Replace the hostname on an old link and keep its path and fragment.
- **Spec:** `spec/CAD Share Viewer - Spec.md`.
- **Development plan:** `plan/CAD Share Viewer - Development Plan.md`, with milestones M0–M13.
- **Implementation log:** `docs/IMPLEMENTED.md` has a detailed per-milestone record of what was built and why. Read it before changing a feature.

---

## 2. Working with the product owner (standing rules: follow these)

**Delivering work**
- For viewer milestones and fixes, deliver a **single HTML file** for manual testing, with the test parts working. For Cloud changes, test the hosted My parts and viewer screens with a local Worker or the deployed preview.
- Along with it, give a short **test list** (numbered steps) and **QA questions**, asked as tap-to-answer choices if your interface has them, otherwise as a short list.
- Keep summaries short.
- **Every HTML file you deliver, and every HTML export the app makes, must end in `.ppart.html`** (it was `.PartView.html` before the rename; the app strips either ending from export names).
- Since test parts now load by URL (§5), the owner tests on the live site (https://portable.parts), or on a local static server running `site/`.

**Testing time (the owner is strict about this)**
- **Do not run the full e2e suite before delivering.** Run only the tests for the features you changed, unless the owner asks for more. The full desktop suite is about 6.5 minutes and the phone suite about 4 minutes on 2 cores, which the owner considers far too long.
- **Never run two Playwright runs at the same time** on this kind of machine. They fight over the CPU, slow both down, and cause flaky failures.
- Run unit tests by file (`npx vitest run tests/unit/<file>`), not the whole suite, when only one area changed.
- Keep `E2E_TARGET=hosted` off. Use the single-file build for viewer tests and the Cloud Pages build for Cloud screen tests.

**Git**
- Commit locally; **don't push** unless asked.
- Use the current agent's identity. For Codex, use `git -c user.name=Codex -c user.email=codex@openai.com commit`. Set the identity for the command so the user's Git settings stay intact. Add the environment's attribution trailer when it provides one.

**Product decisions to respect**
- **Large models:** always show the **real model and only the real model**. No decimation and no bounding-box preview; a longer load is fine.
- **Titles:** the page title reads `3D Model Author View - <name>` or `3D Model Machinist View - <name>`. A Cloud part (`/p/<id>`) names the tab `Project - Part`, or just the part's name outside a project (owner, 2026-12-15). File sizes are shown in short form.
- **One part at a time:** a STEP plus its prints. Opening a new STEP starts a new part.
- **Linked files (M13):** use the link **exactly as typed**, with no default path; the Add button is disabled while the field is empty.
  - If a file can't be loaded, **just say so**: no "pick from your device" fallback.
  - If a linked file changes, hide the callouts on it and say why. **Use new file** (Author mode) marks those callouts Outdated until each is edited or marked correct.
  - The **Pack linked files inside** checkbox must always explain exactly what it does to the share.
- **S Pen:**
  - The side button deselects everything, whether the pen touches the screen or hovers over it.
  - Pressing it from a distance uses an opt-in device setting. It relies on Air actions sending media controls, with Portable Parts holding the media session through a silent audio loop.
  - This hasn't been checked on a real Galaxy phone.
- **Callouts:** the balloon shows the callout's name, which defaults to its type plus its value. Balloons can be dragged in 3D and 2D, and edited and deleted from the cards.
  - On drawings made from the model, callouts show as plain text boxes.
  - On uploaded prints, a callout shows only its number.

---

## 3. Status

| Milestone | Status |
| --- | --- |
| M0 spikes, M1 skeleton, M2 STEP, M3 picking, M4 measuring, M5 package/links | done |
| M7 HTML export, M8 callouts/notes, M9 prints | done (M9 passed QA) |
| M11 shop-floor UX (without large-model work) | done |
| M13 files by URL | done. GitHub Pages URLs passed Android QA. The current viewer is served from portable.parts. |
| M12: section plane only | done and tested by the owner |
| **M6 password encryption** | planned |
| M10 machinist replies | after M6 |
| M12 rest: embed view (`?embed`) and Copy embed code | done 2026-12-13, built before M6/M10 on request. QR stays out (owner); data-URI embeds dropped in M0. |
| Portable Parts Cloud preview | uploads, sharing, offline downloads, project folders and thumbnails built |

### Cloud behavior

- **My parts** accepts an exported `.ppart.html` or loose STEP and print files via Upload or drag-and-drop. The importer reads the real package block in a full export and enforces the plan's file limits inside the package. The main app offers **Upload to Cloud** when signed in and **In your Cloud** for already uploaded content.
- **Project folders** are optional and expand or collapse. The folder-plus icon above the list creates a folder. Choose a folder when uploading, or move a part with its edit icon. Projects have no privacy of their own (owner, 2026-12-15): each part's setting decides who can open it, and the project's edit dialog has **Make all public** and **Make all private** to set every part at once. Project branding wins over a part's own. Renaming or moving a part preserves its link.
- **Edit and share**. Clicking a part name opens Author mode for the signed-in owner. The three-node Share icon offers a viewer link or a complete `.ppart.html` file. Both open in View mode. The complete file packs linked attachments when they are reachable and unchanged. Edit dialogs confirm privacy changes and permanent deletion. Deleting a folder unfiles its parts, which keep their own privacy.
- **Cloud branding**. Account defaults and optional project overrides use the part's title, icon, and theme settings. They apply to loose-file uploads and to Make a Portable Part. The folder's Make a Portable Part icon starts the draft in that project and uses its branding. Existing `.ppart.html` imports keep the saved branding. Migration 0006 stores the defaults on accounts and folders.
- **Saving and versions** (Phase 3, owner 2026-12-15). The owner's Cloud part in Author mode **autosaves** under the same link (`PUT /api/parts/<id>`) 10 seconds after the last edit, and at once when the tab is hidden. A status reads Unsaved changes, Saving… or Saved. A failed save shows Retry and tries again after 30 seconds. Saves carry `X-Save-Session` (one per page load), so one editing session updates one version in place (migration 0007). The thumbnail is sent once per session. A project's branding shown over the part isn't saved into it. The free plan keeps the current version only. Pro keeps the last 10, plus versions marked **Keep permanently**. The part's edit dialog in My parts lists versions with **Restore**. Storage use counts every kept version.
- **Downloaded copies** from My parts carry `manifest.cloud` (link plus the version's SHA-256). Opened online off the Cloud's own pages, the viewer asks `GET /api/parts/<id>/latest` (public parts only, no cookies, CORS `*`). If the Cloud has a newer version, it shows "This part has a newer version in Portable Parts Cloud" with **Open the latest**. This is the only request a copy makes to the Cloud (`src/cloud/latest.ts`).
- **My parts** has search (by part or project name), sort (newest, name, largest; remembered), and an **Account** card. **Download all parts** zips every part as a `.ppart.html` (about 13 MB each, a folder per project, `src/cloud/zip.ts`). **Delete account** asks for the password, then `DELETE /api/me` removes all files and rows at once.
- **Deletion warning** (owner, 2026-12-15): free files are deleted 90 days after upload. My parts shows a red warning at the top for files due within 7 days (`expiringSoon`, `ExpiryWarning`), listing them with a Download button (one file, or a zip for several), and the Deleted on column turns red with "in N days". No reminder email: sending to users needs Workers Paid, and the owner chose to stay on the free plan.
- **Cleanup**: the daily cron (`cloud/src/versions.ts` `purgeParts`) deletes the files, versions, thumbnails and rows of expired parts, and of parts deleted more than 30 days ago. `sweepOrphans` then deletes R2 files that no version points to and that are over a day old (one list page a day, cursor in `meta`).
- **Sign-in** (WorkOS AuthKit, owner 2026-12-15; `cloud/src/workos.ts`, `auth.ts`). The sign-in page posts a plain form to `POST /api/auth/start`, which (rate-limited) stores a one-time state (migration 0008 `auth_states`, 10 minutes, only its hash) plus a `pp_auth_state` cookie, and redirects to WorkOS's authorize URL (`provider=authkit`; `signup=1` from Create account asks for the sign-up screen). WorkOS returns to `GET /api/auth/callback`, which checks the state against the cookie, exchanges the code server-side with `WORKOS_API_KEY`, and signs in the account with that WorkOS user ID or creates it. Each new account emails the owner (`announceSignUp`, via the `ALERTS` binding from alerts@portable.parts; a failed email never blocks the sign-in). The invitation code was removed on 2026-12-15 (owner). Problems go back to `/login?error=<reason>`. Sessions are our own cookie: 90 days, renewed while in use, so returning users rarely count as WorkOS monthly active users. Delete account is confirmed by typing the account's email. Migration 0008 wiped every account and part (owner's choice: no password accounts carry over). Secrets: `WORKOS_CLIENT_ID`, `WORKOS_API_KEY`. Redirect URI: `https://cloud.portable.parts/api/auth/callback`.
- **Thumbnails** are generated in the browser during upload from the STEP model or an available supported print. The Worker validates JPEGs up to 512 × 512 pixels and 48 KiB and stores them in D1 for the owner. My parts enlarges the thumbnail on hover or keyboard focus. Older uploads and files without a renderable source show a placeholder. For encrypted parts, defer thumbnails until encryption supports explicit opt-in.
- **Cloud downloads** from My parts or the Cloud viewer use the same self-contained viewer as regular exports. The Share panel shares the edited copy under `/viewer#1.…`. A plain `/p/<id>` link opens the stored part. Older `/p/<id>#1.…` Share links open the fragment.

Built on request outside the plan:
- branding: icon, title, themes (dark, light, shop, blueprint, mono, hacker, custom)
- callout names, editing and deleting; draggable balloons; hole patterns
- sharp corner for radii (where the two lines meet), kept as a point
- Point↔Point with red ΔX, green ΔY and blue ΔZ legs, signed
- zero point (Author mode). Setting it **moves the STEP file's zero** too (owner, 2026-12-15; `src/zero/`): every 3D CARTESIAN_POINT of the geometry shifts in the file's own unit, except a representation's own coordinate system (OpenCascade applies it to the shape) and 2D pcurve points; the moved file is opened and checked (same faces, edges, surface types, box moved by exactly the offset) before it replaces the original. Callouts (anchor, view, pick points), saved views, kept points and the section move with it (`zero/moved`; `modelRev` redraws). Assemblies move only their top-level placements (`shiftAssembly`), whether the CAD program placed parts by assembly occurrences or by mapped items (owner: files come from every CAD program): each part's own geometry stays byte for byte, a part used several times is stored once, and a placement point shared with anything else gets a moved copy. Every vertex of the moved file is checked. Linked STEPs, unknown units and a top level with shapes of its own keep the zero as a setting, with a notice. Test files: `test-files/nested_assembly_mm.step` (`tools/make_nested_assembly.py`) and `mapped_assembly_mm.step` (`tools/make_mapped_assembly.py`).
- phone result bar
- device settings: keep the screen on, big buttons, S Pen
- download any file, plus pictures of the 3D view and drawings as PNG or PDF
- the home page and GitHub Pages setup

**Future features (owner, 2026-12-15, not built):**
- Hole coordinate lists: generated automatically and shown to the side, one list per identical diameter; hovering a row highlights that hole on the model.
- Opening the app online as the web viewer (about 1 MB) instead of the 13 MB offline viewer: the app takes about 64 s on a slow phone connection today.

**Open QA:** the M11 Keep screen on and Shop theme / Big buttons settings, S Pen on a real phone, and the Add by URL flow with files hosted on Cloudflare Pages.

### M6: what the plan asks for
- AES-256-GCM with PBKDF2-HMAC-SHA256 (600,000 iterations); the salt and IV go in the package header (`src/codec/header.ts`, `container.ts`).
- A password field in the Share panel, **on by default**, that can be switched off, with a strength meter.
- A password prompt before decoding, with a clear wrong-password message.
- Encryption test vectors added to `test-files/golden/` (never regenerate existing vectors).
- Every M5 link must still open.
- **Watch out:** `crypto.subtle` exists only in secure contexts (https, localhost). An http static server has no WebCrypto. Decide with the owner whether to accept that (GitHub Pages is https) or ship a JS fallback.
- Linked files (M13) aren't encrypted, by the owner's decision ("no encryption right now"). Ask whether M6 should cover them.

### M10: what the plan asks for
- A Reply tool in View mode: notes on the model or a print, pinned measurements, replies to a specific callout, and a name or initials field.
- **Send reply** produces a complete package (original plus replies) through the same Share panel, encrypted with the original password by default.
- Replies show in a distinct colour, the designer can answer, and replies stack.
- `manifest.replies` already exists in the store and codec.

---

## 4. Commands

Requires Node 22. Playwright uses an installed Chrome via `PW_CHROME_PATH` (for example `/usr/bin/google-chrome`); Firefox and WebKit projects exist but aren't installed or used.

```bash
npm install
npm run dev                 # dev server; serves test-parts/ from test-files/
npm run typecheck
npm run build:single        # dist-single/cad-share-viewer.html + dist-web/ (web viewer) + site/ (what GitHub Actions runs)
npm run build:cloud         # dist-cloud-site/, including the offline viewer template
npm run build               # also builds the hosted dist/ (not deployed)
npx vitest run tests/unit/measure.test.ts             # one unit file
PW_CHROME_PATH=/usr/bin/google-chrome npx playwright test --project=chromium tests/e2e/section.spec.ts
PW_CHROME_PATH=/usr/bin/google-chrome npx playwright test --project=mobile-chromium tests/e2e/section.spec.ts
PW_CHROME_PATH=/usr/bin/google-chrome node tools/site-shots.mjs   # re-take home page screenshots (after a build)
node scripts/serve-static.mjs site 4174                # serve site/ locally
```

**Build before running e2e:** the tests load `site/PortableParts.ppart.html`, so run `npm run build:single` after changing source.

For Cloud browser tests, also run `npm run build:cloud` and use `tests/e2e/cloud.spec.ts` on Chromium and then mobile Chromium. Use Node 24 for the Cloud Worker and run `npm test -- --run` in `cloud/` for the D1 and R2 tests. The Worker tests apply the migrations in order to isolated storage.

E2E runs against `site/`, served at `http://127.0.0.1:4174` (Playwright starts `scripts/serve-static.mjs`). Any other host is blocked by the `blocked` fixture.

Test hooks on `window`: `__csvViewer` (the main Viewer) and `__csvStore` (the store).

---

## 5. Architecture map

**Stack:** Vite 7, TypeScript strict, Preact, three.js 0.180 (LineSegments2/LineMaterial fat lines), Vitest, Playwright. OpenCascade (`replicad-opencascadejs`) runs in a worker. Brotli is WASM.

**The single-file build**
- `vite build --mode single`, then `scripts/finalize-single.mjs`.
- That step inlines the workers and embeds the WASM as gzip+base64 `<script>` blocks.
- It also embeds the Test parts **list only** as `<script type="application/json" id="sample-parts">`; HTML exports remove this block, so exports have no menu.
- It writes `dist/viewer-template.html`, the template HTML exports start from.
- `scripts/make-site.mjs` then builds `site/`: `index.html` and `assets/` from `site-src/`, `PortableParts.ppart.html` (plus the old-name redirect `PartView.PartView.html`), `test-parts/` (copied from `test-files/` per `scripts/sample-parts.mjs`), and `.nojekyll`.
- The CSP in `index.html` sets `connect-src 'self' https: blob: data:`.

**Where things live**

| Area | Files |
| --- | --- |
| Boot, file opening, linked files | `src/boot/boot.ts`: `openFiles`, `openOneFile`, `openLinks`/`addByUrl`, `fetchLink` (progress, `cache:'no-cache'`), package decode and load, fingerprint check. `src/boot/samples.ts` holds the Test parts list and links (`test-parts/<encoded path>`). |
| Store | `src/store/state.ts` (one reducer, all actions, `shownCallouts` selector), `store.ts` (`useStore`), `content.ts` (file bytes by id), `tasks.ts`. |
| Package format | `src/codec/*`: manifest JSON (`manifestJson`/`parseManifest`), container and header, Brotli via worker. Golden vectors are in `test-files/golden/`. |
| Viewer | `src/viewer/viewer.ts`, one big class. It covers: scene, picking (vertex, edge, face, and kept `point`), dimensions, callout balloons, loupe, the zero marker, kept points, drawing style, palette, and the **section plane**. With a section, rendering takes two passes: pass one clips and counts in the stencil; pass two, unclipped, draws the cap and helpers. `stencil: true` must stay on, and the background is suspended in pass two. `viewerOfCanvas` maps each canvas to its viewer for picture export. |
| Geometry and measuring | `src/geometry/brep.ts` (B-rep `Geometry`: faces, edges, vertices, bbox). `src/measure/measure.ts` holds pure measuring functions: `smartMeasure`, `pointToPointMeasure` with `deltaLegs`, `sharpCorner`, zero-point helpers, hole patterns, and more. |
| Tools | `src/tools/registry.ts`: `TOOLS`, `applyPick`, `promptFor`, `resultFor`, `complete()`. Tool flags: `done`, `authorOnly`. |
| Callouts | `src/callouts/model.ts` (`Callout`, with `name`, `pin`, `on3d`, `balloon`, `outdated`, plus `calloutOnFile`). `actions.ts` handles add, pin and edit. |
| Prints | `src/prints/*`: PDF (pdf.js), DXF (parse, sheet, measuring), drawings made from the model (`drawing.ts`). |
| Share and export | `src/ui/SharePanel.tsx` (tiles, **Pack linked files inside** with its explanation), `src/share/htmlExport.ts`, `tiers.ts`. The **Web HTML file** (owner, 2026-12-15; `src/share/webExport.ts`), named `<name>.web.ppart.html` so the name says it needs internet, is the **web viewer** plus the package: `npm run build:web` (Vite mode `web`, `finalize-single.mjs --web`) builds the viewer without its four big pieces (Brotli decoder, OpenCascade, pdf.js and its worker, dxf-parser), which `src/web/pieces.ts` downloads only from portable.parts/web/ (never a CDN, owner), checks by SHA-256, and retries until it gets (Try again in the notice). `make-site.mjs` publishes `web/viewer.html`, `web/offline-viewer.html` and the pieces. No frames (ChatGPT's side panel blocks them). The pdf.js worker piece is a classic IIFE worker: module workers from Blob URLs fail in file:// pages. Rule (owner): make the offline `.ppart.html` by default; the web file only for showing a part in a chat window. For AI assistants: `site-src/llms.txt` (portable.parts/llms.txt) and `site-src/tools/make-ppart.py` (standard-library Python: the offline file by default from portable.parts/web/offline-viewer, `--web` from portable.parts/web/viewer, `--viewer` for a saved page, and always a link); `tests/unit/makePpart.test.ts` checks it adds the part exactly as the app does. Never put an HTML comment (`<!--`) in source strings: `finalize-single` refuses to inline a script containing one. `src/share/exportView.ts` rasterizes the DOM, WebGL canvases and SVG into PNG or a one-page Flate PDF. `fingerprint.ts` holds `fingerprint` (size plus cyrb53, since there's no `crypto.subtle` on http), `linkOk` and `nameOfLink`. |
| UI | `src/ui/components.tsx` (App, TopBar, file card, ViewerPane, Test parts menu, effect hooks such as `useZeroPoint`/`useKeptPoints`/`useBrandEffects`/`useDeviceEffects`). `MeasurePanel.tsx` (result card), `Callouts.tsx` (strip, author panel, editor, Outdated badge, Mark correct), `FilesPanel.tsx` (Files panel, Add by URL, downloads, changed banner), `Section.tsx`, `DrawingPane.tsx`, `PrintArea.tsx`/`PrintPane.tsx`, `DisplayMenu.tsx` (with device settings), `device.ts` (wake lock, gloves, S Pen), `loupe.ts`, `theme.ts`/`brand.ts`, `styles.css` (one large stylesheet with many phone `@media` overrides; check them all when moving a control). |
| Home page | `site-src/index.html` (static, inline CSS, system fonts, black/white/blue). Screenshots: `tools/site-shots.mjs` writes `site-src/assets/*.jpg`. The Cloud's landing page is `site-src/cloud.html` (portable.parts/cloud: benefits, Free and Pro plans with Pro marked Coming soon, a beta notice, questions); its screenshots come from `tools/cloud-shots.mjs` (uploads sample STEPs through the app to a stand-in Cloud for real thumbnails, then shoots My parts and a shared part on a phone). Signed-out visitors to cloud.portable.parts are sent there. Keep its plan table in step with `cloud/src/plans.ts`. |
| Cloud (Portable Parts Cloud) | `cloud-web/login.tsx` handles sign-in. `cloud-web/parts.tsx` and `parts-list.tsx` handle My parts, uploads, folders and edit dialogs. `src/cloud/` contains the API client, package handling, and browser thumbnail rendering. `src/ui/Cloud.tsx` integrates the viewer. `scripts/make-cloud-site.mjs` builds Pages routing, serves the viewer at `/p/*`, and publishes the self-contained export template as `/viewer-template.bin`. `cloud/src/index.ts` serves `cloud.portable.parts/api/*`, and on `cloud.portable.parts/p/*` it only adds link-preview tags to the Pages viewer page (public parts: name and thumbnail; anything else: a generic preview). Public parts' thumbnails (`/api/parts/<id>/thumbnail`) are public for those previews; private and encrypted parts' stay owner-only. D1 `portableparts-cloud` stores accounts, parts, folders and thumbnails. Migrations 0004 and 0005 add project folders and thumbnails. R2 `portableparts-cloud-files` stores packages with a 9.5 GB cap and daily alerts. `.github/workflows/cloud.yml` applies migrations and deploys the Worker before publishing the Pages project `portableparts-cloud`. Plan: `plan/Portable Parts Cloud - Plan.md`. |
| CI and deploy | `.github/workflows/deploy.yml`: on push to `main`, runs `npm ci`, typecheck, `build:single`, then deploys `site/` to **Cloudflare Pages** (project `portableparts`, served at **https://portable.parts** and `www.`; DNS CNAMEs in the Cloudflare zone) with `cloudflare/wrangler-action` (needs secret `CLOUDFLARE_API_TOKEN`, a Pages-Write-only account token, and variable `CLOUDFLARE_ACCOUNT_ID`). GitHub Pages was unpublished on 2026-12-15, so old `airfield20.github.io/PortableParts/…` links no longer forward. `.github/workflows/ci.yml` runs typecheck, build and the URL check. Local Cloudflare work uses the global `cf` CLI (logged in by the owner). |

**Package/manifest fields added after M5:** `brand`, `origin`, `defaultView`; files carry `url` and `fp`; callouts carry `pin`, `on3d`, `balloon`, `name`, `outdated`; plus `replies` and `notepad`.

**Test parts:** `scripts/sample-parts.mjs` lists them. They include `measure/rounded_plate_mm.step` (a 60×40×10 plate with R5 corners, made by `tools/make_rounded_plate.py`) and the flange with prints (`test-files/prints/*`, made by `tools/m9_make_prints.py`). The Python tools need OCP (`pip install cadquery-ocp`).

---

## 6. Gotchas learned the hard way

- three.js clears the screen on every render when `scene.background` is a Color, even with `autoClear = false`. Multi-pass rendering must null the background for later passes.
- Recent three.js creates WebGLRenderer without a stencil buffer; set `stencil: true`. Render targets need `stencilBuffer: true` too.
- `Mesh.raycast` with a FrontSide material ignores back faces. The section's cap test uses the BackSide stencil meshes.
- On a pen `pointerup`, `button` names the button that was **released** (2 for the S Pen). Don't treat it as a press.
- `crypto.subtle` doesn't exist on plain-http pages.
- **No analytics on the part viewer** (owner, 2026-12-14). The public app, exported files served by Pages, the Cloud viewer, and Cloud packages use `Cache-Control: no-transform` where they are served by Cloudflare. Check `site-src/_headers`, `scripts/make-cloud-site.mjs`, and the package response in `cloud/src/index.ts`. Analytics are allowed on the home page and Cloud service screens.
- **Abuse protection for portable.parts** (owner, 2026-12-14):
  - The cloud Worker answers only on its routes `cloud.portable.parts/api/*` and `/p/*` (`workersDev: false`, `previewUrls: false`).
  - Worker rate limits: sign-in and sign-up 10 a minute per IP (`AUTH_LIMIT`), part links 120 a minute per IP (`VIEW_LIMIT`).
  - Zone rate-limiting rule (the free plan's one rule): more than 20 requests in 10 s to `/api/auth/*` or `/api/parts*` from one IP is blocked for 10 s.
  - Bot Fight Mode is on, with the JavaScript detection it requires. Viewer pages stay script-free because of `no-transform`.
  - A $1 billing budget alert emails the owner if any usage-based charge appears.
  - Workers stays on the free plan, so a flood stops the service for the day instead of billing.
  - Not done (owner): edge caching of public files.
- **DNSSEC is on for portable.parts** (2026-12-14, Cloudflare Registrar adds the DS record). Before moving the domain's DNS away from Cloudflare, turn DNSSEC off and wait for the DS record to clear, or the domain stops resolving for validating resolvers.
- OpenCascade treats an AXIS2_PLACEMENT_3D listed among a representation's items as that representation's own frame and applies it to the shape. Moving a zero must leave those alone, and a mapped item's target must not be listed there.
- The app code contains the string `ISO-10303-21` (STEP detection), so don't search the HTML for it to prove no STEP data is embedded.
- dxf-parser's logger writes to localStorage; `src/shims/loglevel.ts` replaces it.
- Cloudflare's browser integrity check on portable.parts answers 403 to Python's default `Python-urllib` user agent (curl, wget and python-requests get through). `make-ppart.py` sends its own user agent; anything else that fetches from portable.parts in Python must too.
- Chrome applies CSP `form-action` to every redirect after a form submit. The Cloud screens' CSP (`scripts/make-cloud-site.mjs`) allows `https://api.workos.com https://portable-parts.authkit.app` so the sign-in form can reach WorkOS. Renaming the AuthKit address or adding a custom domain needs this updated too (owner: the name stays portable-parts).
- Playwright doesn't intercept the request that follows a redirect fulfilled by `route.fulfill` (it goes to the real network). Cloud e2e stand-ins forward with a meta refresh instead. In the Worker tests, `exports.default.fetch` follows redirects unless the request has `redirect: "manual"`.
- Phone layout:
  - The result card sits at the top as a slim bar.
  - `.fit-row` (Section and Fit) stays at z-index 5, and goes to 8 only while the section panel is open, so it doesn't cover the result card.
  - The section panel docks above the tool strip on phones.
- One e2e test (`shopfloor.spec.ts`, "kept point… legs") flaked once on desktop and passed 4 out of 4 on repeat.

---

## 7. Delivery checklist (per change)

1. Implement, then `npm run typecheck`.
2. Run unit tests for the touched area only.
3. Build the affected output and run the relevant e2e specs on `chromium` and then `mobile-chromium`.
4. Update `docs/IMPLEMENTED.md` with a short section.
5. Commit (see §2).
6. For viewer changes, deliver `site/PortableParts.ppart.html` renamed to `PortableParts-<what>.ppart.html`, with a numbered test list and QA questions. For Cloud deployment requests, watch the workflow through completion, confirm the production migrations and deployment, and exercise the changed screens.
