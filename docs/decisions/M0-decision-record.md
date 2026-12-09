# M0 decision record — spikes

2026-12-09 · Status: **decided** for geometry and compression. **Android Chrome passed** every device check (results in `device-results/`). **Still pending:** iPhone, Cloudflare Pages downloads, and measuring your own STEP parts.

M0 answers the questions that could force a redesign before more of the app is built. Spike code lives in `spikes/`. It's throwaway and isn't part of the app build.

## Summary of decisions

| Question | Decision |
|---|---|
| Exact B-rep geometry in the browser | **OpenCascade via `replicad-opencascadejs` 1.2.1** (full OCCT API in WASM), for both the display mesh and exact face and edge data. It **replaces `occt-import-js`**: one WASM, not two. |
| Compression | **Brotli** (`brotli-wasm`, 0.5 MB gzip). Quality 11 for packages that can fit a link, quality 9 above that. Deflate stays as the format's fallback codec. |
| STEP minify | **Dropped.** Saves about 2% after compression. |
| Link tiers | QR 1,500 / Anywhere 2,000 / Email and chat 8,000 characters as in the spec. The "Browser only" tier stays at 64,000 until the iPhone result is in; desktop Chrome keeps 4,000,000. |
| Local HTML (single file, inline WASM, Blob worker, file://) | **Works on desktop Chrome and Android Chrome** with the full OCCT build, at 9.9 MB. iPhone pending. |
| Data URI embeds | **Not viable; drop from M12.** A viewer-sized data: page doesn't load, and WebCrypto is unavailable there. |
| Files by URL | `raw.githubusercontent.com` and **GitHub Pages** work cross-origin (confirmed on Android). Cloudflare Pages pending. |

## 1. Exact geometry

**The requirement (spec):** every face's surface type and exact parameters (plane, cylinder radius and axis, cone, sphere, torus) and edge curves, matching the CAD source to 0.001 mm. It must run in a worker, from file://, under a CSP without `'unsafe-eval'`.

### Candidates

| | Candidate | Result |
|---|---|---|
| A | `occt-import-js` (current) + a JavaScript reader of the STEP file's surface entities, joined by face order and checked geometrically (mesh vertices must lie on the surface) | Exact where it works. **46 of 55 real-world files**. Fails on assemblies (instanced bodies with placements), entity types it doesn't know (I-DEAS), faces OCCT heals on import, and one parser crash. Closing the gaps means re-implementing STEP semantics that OCCT already has. **Rejected.** Kept as an independent cross-check (see "How we know the numbers are right"). |
| B | `@tx-code/occt-js` 0.1.7 | Gives B-rep topology (faces → edges → vertices, edge polylines), but **no surface types or parameters**. **Rejected for measuring.** |
| C | `replicad-opencascadejs` 1.2.1 (OpenCascade 7.x compiled with a broad API) | **All 62 files pass** (55 real-world + 7 generated), 4,592 faces. Worst error **7.4×10⁻⁷ mm and 3.7×10⁻⁵°**. **Chosen.** |
| — | Custom `opencascade.js` build | Not tried. It needs an Emscripten Docker build. It's the fallback if C hits a wall, and the way to remove the two workarounds below. |

### Test sets

- **Generated (7 files, 475 faces):**
  - cube with hole (AP214, AP242)
  - inch L-bracket with fillet
  - flange with 6 countersunk holes and chamfer
  - turned shaft with torus fillets (AP203)
  - 1.6 MB plate with 400 holes
  - mixed part with sphere, torus, B-spline loft and a cylinder tilted 30°

  Ground truth comes from `tools/m0_ground_truth.py` (OpenCascade via Python), in `test-files/expected/*.geom.json`.
- **Real-world (55 files with geometry, 4,117 faces):**
  - CAx-IF interoperability files exported by **CATIA V5, Pro/ENGINEER (Creo), Siemens NX/UG, I-DEAS and CoCreate**, including multi-part assemblies
  - **Autodesk Inventor**, **Siemens NX 8** and **SolidWorks 2010** exports
  - 14 FreeCAD-library parts written by older OpenCascade versions (6.3–7.5)

  The files come from public GitHub repos and aren't checked in. Sources are listed in `spikes/geometry/real-world-sources.md`.

### Results for C (`spikes/geometry/real_cand_c.json`, `own_cand_c.json`)

- Face types: 4,592 of 4,592 correct (planes, cylinders, cones, spheres, tori, B-spline, surfaces of revolution).
- Parameters: every analytic face within 7.4×10⁻⁷ mm and 3.7×10⁻⁵°.
- In the browser (desktop Chrome, file://, Blob worker, CSP without `'unsafe-eval'`), from the device test page:
  - OpenCascade ready in **0.66 s** (unpack 0.5 s, start 0.11 s)
  - test parts read in 27–273 ms
  - features read: cube hole **Ø20.000 mm**; flange **6 × Ø8.000 mm**, bore Ø40.000 mm, countersinks **90.000°**; bracket **R 0.1250 in**; shaft fillets **R 1.000 mm**
- Display mesh with the same library (Node): the 1.6 MB plate takes 4.6 s against 3.8 s with occt-import-js. Real models were faster with C: 10.5 s against 19.9 s on a 7.6 MB SolidWorks model, 0.5 s against 1.2 s on a sprocket.
- Size: 22.9 MB WASM, **7.2 MB gzip**. The single-file HTML is **9.9 MB** with the WASM stored gzip+base64, about the same as M2 today (10.5 MB with occt-import-js stored raw).
- License: LGPL-2.1, same as occt-import-js. Counsel review still applies (spec).

### Workarounds C needs (each with a test that fails the build or the suite if it breaks)

1. **No `gp_Cone` / `gp_Torus` bindings in this build.** Cone and torus parameters are recovered from exact surface points (`BRepAdaptor_Surface.Value`): three points give a circle, and two circles give the cone or torus. Error ≤ 10⁻⁶ mm on every cone and torus in both test sets.
2. **The Emscripten glue builds functions from strings** (Embind invokers, emval method callers), which the CSP blocks. These are replaced at build time with closures that do the same calls, as M2 does for occt-import-js. The build fails if the anchors change.
3. **This build has no `wasmBinary` option.** The page instantiates the WASM itself through `instantiateWasm`.

A custom build (fallback above) with the cone/torus bindings and `-sDYNAMIC_EXECUTION=0` would remove all three.

### How we know the numbers are right

C and the ground truth both use OpenCascade, so on their own they would agree by construction. Candidate A is independent: it parses the numbers straight from the STEP text with no OpenCascade. On the 46 files it could read, it matches OpenCascade's values to 10⁻⁷ mm. So OpenCascade reports what the file says. The generated parts add a second check against the dimensions they were designed with: Ø20 hole, 90° countersinks, 0.125 in fillet.

## 2. Compression

**Real STEP files:** 66 of the real-world set, median 35.6 KB raw (`spikes/compression/results_real.json`).

| | deflate (native) | Brotli q11 |
|---|---|---|
| Median ratio | 4.5 : 1 | **6.3 : 1** |
| Median saving vs deflate | — | **29.6 %** |
| Files fitting Email and chat (≤ 8,000 chars, 10 % margin) | 26 | **34** |
| Files needing HTML | 6 | 4 |

- STEP minify saves 1.5% (deflate) and 2.2% (Brotli) after compression. **Dropped.**
- Brotli in the browser: `brotli-wasm` 3.0.1, 1.06 MB WASM, **0.5 MB gzip**, Apache-2.0. Decoding takes ≤ 31 ms even for a 7.6 MB part. Encoding at q11 takes 0.1 s for parts that fit a link and 3.9 s for 1.5 MB, so use **q11 when the package could fit a link, q9 otherwise**. It runs in a worker with progress.
- The test set is real CAD output but not the user's own parts. The spec's 5:1 assumption is close to deflate's 4.5:1; Brotli does better. Re-run `spikes/compression/bench.py` on 20+ of your own parts to set final tier defaults.

## 3. Local HTML from file://

**Desktop Chrome passes.** The 9.9 MB page runs from file:// with OpenCascade inlined (gzip+base64 in a `<script type="application/octet-stream">` block, unpacked with `DecompressionStream`), a Blob-URL worker, and a hash-pinned CSP. This is the same storage the spec plans for packages.

**Android Chrome passes** (Chrome 158, Android 10, 8 cores, 8 GB; opened through a `content:` URL from the phone's file app):

- OpenCascade ready in **0.86 s** (unpack 0.68 s, start 0.14 s)
- all 5 test parts **PASS**, exact to 3.6×10⁻⁷ mm
- reads take 77–140 ms; the first read takes 444 ms (warm-up)
- WASM heap 105 MB, well under the 500 MB ceiling

**Pending:** iOS Safari (from Files, Mail and Messages), and Android from a Gmail attachment.

## 4. URL length

Desktop and Android Chrome both keep a **4,000,000-character** fragment through `history.replaceState` and `location.hash`. iOS Safari is pending. Mail and chat apps can be stricter; that's checked when links exist (M5).

## 5. Data URI embeds

| | small data: page | 10 MB data: page (viewer size) |
|---|---|---|
| Loads | yes (desktop and Android) | **no** on desktop or Android (no reply in 10 s) |
| WASM | yes | — |
| Blob worker | yes | — |
| WebCrypto (`crypto.subtle`) | **no** (not a secure context, origin `null`) | — |

Decision: **drop data URI embeds from M12.** The viewer can't fit in one, and password-protected packages couldn't be decrypted there. The `/embed` iframe route (hosted) remains the embed path.

## 6. Files by URL

- `raw.githubusercontent.com`: cross-origin download works from file:// (it sends `Access-Control-Allow-Origin: *`).
- **GitHub Pages: works** (threejs.org, 80.9 KB in 268 ms from Android).
- Cloudflare Pages: **pending.** Paste a `*.pages.dev` file URL into section 4 of the device test page.

## Effect on the plan

- **M2 rework (do next, before M3):** replace occt-import-js with the replicad build for display, keeping M2's features and tests. The single file stays about 10 MB.
- **M3:** the geometry service reads exact faces from the same OpenCascade instance. Picking maps triangles to faces as M2 already does. Add edges, vertices and adjacency through `TopExp`.
- **M5:** codec v1 uses Brotli (codec id 1), with deflate as codec id 0 for decoding. No STEP minify.
- **M12:** remove "Data URI embeds".
- **Spec updates:** Compression (Brotli default), STEP minify (dropped), Data URI embeds (dropped), exact-geometry library (decided).
