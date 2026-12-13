# PartView (free forever) — project package

(Formerly "CAD Share Viewer".)

Everything produced so far for the CAD Share Viewer: a static web app that lets a CAD designer send a machinist a STEP model, prints and dimension callouts as one link or one HTML file, measured on a phone at the machine.

Snapshot date: 2026-12-13.

## Publish on GitHub Pages

The repo builds and publishes itself with GitHub Actions (`.github/workflows/pages.yml`):

1. Push this repo to GitHub (branch `main`).
2. In the repo on GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Every push to `main` runs **Publish to GitHub Pages** (Actions tab): `npm ci`, type check, `npm run build:single`, then publishes `site/`.
   You can also run it by hand from the Actions tab (Run workflow).

What gets published (`site/`, made by `scripts/make-site.mjs`):

| Path | What it is |
| --- | --- |
| `index.html`, `assets/` | Home page (source: `site-src/`) |
| `PartView.PartView.html` | The app: one HTML file |
| `test-parts/` | Files for the app's Test parts menu, loaded by URL (copied from `test-files/`) |
| `.nojekyll` | Tells GitHub Pages to serve files as they are |

The home page screenshots come from the real app: `npm run build && node tools/site-shots.mjs` (rewrites `site-src/assets/*.jpg`).

## App (milestones done: M1–M5, M7–M9, M11, M13, section plane from M12; next: M6, M10, rest of M12)

Requires Node 22.

```bash
npm install
npm run dev            # dev server (CSP off for HMR; long-task badge on)
npm run build          # dist/ (hosted site) + dist-single/cad-share-viewer.html + site/ (GitHub Pages folder)
npm run build:single   # just the one-file app and site/ (what GitHub Actions runs)
npm run check:urls     # fails on any external URL in the builds
npm run test:unit      # Vitest
npm run test:e2e       # Playwright, against site/ served at http://127.0.0.1:4174 (scripts/serve-static.mjs), other hosts blocked
npm run test:e2e:quick # one build (single file), desktop Chromium only; add spec paths to run just those
npm run test:e2e:phone # one build (single file), phone only
E2E_TARGET=hosted npx playwright test --project=chromium   # the other build
npm test               # all of the above
```

QA URL options: `?slow` slows loading of non-STEP files so the loading animation is visible; `?perf` shows the long-task badge.
Test parts: `test-files/` (expected values in `test-files/expected/`), regenerated with `python tools/make_m2_corpus.py` (needs `pip install cadquery-ocp`).
Sample prints (PDF, DXF, JPEG from the flange): `/home/claude/ocpenv/bin/python tools/m9_make_prints.py` (needs OCP, ezdxf, reportlab).
Measurement reference values: `python tools/m4_measure_truth.py` → `test-files/expected/measurements.json` (OpenCascade, independent of the app).
Package golden vectors: `test-files/golden/` (never regenerated; `npx vite-node scripts/make-golden.ts` only adds missing ones).
Status, test results and the manual checklist live in `docs/IMPLEMENTED.md`; M0 spike decisions in `docs/decisions/M0-decision-record.md`.
`npm run build:m0` builds the M0 device test page (`dist-m0/m0-device-test.html`); spike scripts are in `spikes/`.

## Contents

| Path | What it is |
| --- | --- |
| `spec/CAD Share Viewer - Spec.md` | Product and technical spec (Markdown) |
| `spec/CAD Share Viewer - Spec.pdf` | Same spec as PDF, with the architecture diagram |
| `spec/CAD Share Viewer - Spec.docx` | Same spec as Word |
| `spec/images/architecture-data-flow.png` | Architecture / data-flow diagram used in the spec |
| `plan/CAD Share Viewer - Development Plan.md` | Incremental development plan, milestones M0–M13 (Markdown) |
| `plan/CAD Share Viewer - Development Plan.pdf` | Same plan as PDF, with the milestone map |
| `plan/CAD Share Viewer - Development Plan.docx` | Same plan as Word |
| `plan/images/milestone-map.png` | Milestone dependency map used in the plan |
| `test-files/cube_hole_AP214IS.step` | 50 mm cube with a 20 mm through hole, STEP AP214 (19,035 bytes) |
| `test-files/cube_hole_AP242DIS.step` | Same cube, STEP AP242 (19,070 bytes) |
| `tools/make_cube_and_measure.py` | Script that generates the test cube with OpenCascade and measures raw, deflate and Brotli sizes |

## Test cube results

Measured with `tools/make_cube_and_measure.py` (434 STEP entities):

| Version | Raw bytes | Deflate bytes | Link chars (deflate) | Brotli bytes | Link chars (Brotli) |
| --- | --- | --- | --- | --- | --- |
| AP214 | 19,035 | 4,047 | 5,396 | 2,886 | 3,848 |
| AP214, minified | 17,893 | 3,967 | 5,290 | 2,877 | 3,836 |
| AP242 | 19,070 | 4,089 | 5,452 | 2,938 | 3,918 |

To rerun: `pip install cadquery-ocp brotli`, then `python tools/make_cube_and_measure.py`.

## Open decisions not yet reflected in the spec

- Compression: the cube test favours Brotli (about 29% shorter links) and shows STEP minify saves only about 2% after compression. The spec still lists deflate as the v1 default and STEP minify as optional.
- "Browser only" link tier: the spec's 64,000-character limit is a conservative placeholder; browsers accept far more. To be set after the M0 spike, which also tests data: URI embeds.

## Live versions

The spec and plan were written as Claude Docs; the Markdown, PDF and Word files here are exports of those docs as of the snapshot date.
