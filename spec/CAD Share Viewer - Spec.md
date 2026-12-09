# CAD Share Viewer — Product & Technical Spec

2026-12-09 · Working title, draft v0.1

## Overview

CAD Share Viewer is a static, serverless web page that lets a CAD designer send a machinist one link (or one HTML file) holding a STEP model, its prints, and dimension callouts with notes. The machinist opens it on a phone or tablet at the machine and takes measurements directly off the 3D model.

All parsing, compression and decompression run in the browser. No file is ever uploaded to a server: in link mode the data lives in the URL fragment, and in file mode it lives inside the exported HTML.

**Problem.** Designers and machinists trade emailed PDFs, screenshots and phone calls to answer "what's this dimension?" Machinists often lack CAD seats, and full CAD viewers are heavy on a phone.

**Goals**

- Open a STEP model on a phone in a mobile browser with no install and no account.

- Measure the model accurately enough to machine from: hole diameters, face-to-face distances, edge lengths, angles, radii.

- Let the designer pin dimension callouts with notes that show in 3D and on the prints.

- Let the machinist send notes and measurements back to the designer as a reply link.

- Share by link when the package is small enough and by a self-contained HTML file when it is not, with the app showing which channels each package fits.

- Embed the viewer in a blog post or any page that allows an iframe.

**Non-goals (v1)**

- Editing geometry or producing CAD output.

- Accounts, cloud storage or version history; live collaboration is planned later over WebRTC (see Sharing and delivery).

- Assembly tools (assembly tree, exploded view); v1 targets single parts, planned for v2.

- Any hosted server, ever: the app is static pages on GitHub Pages or Cloudflare Pages, and future short links and live collaboration must work within that (see Sharing and delivery).

- Full GD&T / PMI rendering from STEP AP242 semantic data (callouts are authored in the app).

- Toolpath, CAM or G-code features.

## Users and core workflows

The app has one page with two modes: **Author** (designer at a desk, mouse and keyboard) and **View** (machinist at the machine, touch). Both modes use the same viewer; Author adds editing tools.

| Persona                       | Device                                            | Needs                                                                                                |
|-------------------------------|---------------------------------------------------|------------------------------------------------------------------------------------------------------|
| CAD designer                  | Desktop or laptop                                 | Drop in files, add callouts with notes, check the size budget, copy a link or export HTML            |
| Machinist                     | Phone or tablet, often with dirty or gloved hands | Open instantly, find a feature, read a callout, measure anything not called out, send questions back |
| Reader of a blog or AI answer | Any browser                                       | See an interactive model inline in the page                                                          |

**Workflow A — designer shares a package**

1.  Open the site and drag in a STEP file plus any prints (PDF, DXF, PNG, JPG, WebP, SVG).

2.  Set the display units and precision; the package always opens in these.

3.  Add callouts: pick geometry, the app computes the measurement, the designer adds a note and optional tolerance.

4.  The share panel shows which channels the compressed package fits (see Size budgets).

5.  Click **Copy link** (rich hyperlink) or **Export HTML**.

**Workflow B — machinist uses it at the machine**

1.  Tap the link or open the HTML file.

2.  The model loads with the designer's saved view and a callout list.

3.  Tap a callout to fly the camera to it and highlight its geometry.

4.  Tap any face, edge or hole to measure it; tap two items for a distance or angle.

5.  Switch to the Prints tab to see the PDF or DXF with matching callout pins.

6.  Tap **Reply** to add a note or pin a measurement, then send the reply back as a link or HTML file.

**Workflow C — embed**

1.  The designer clicks **Copy embed code** and pastes an iframe snippet into a blog or page.

2.  The embedded viewer opens in View mode, with an "Open full screen" button.

## Functional requirements

Measurements must come from exact B-rep geometry (true cylinder radii, plane normals, circle centers), never from the display mesh. A tessellated hole is a polygon, and its measured "diameter" would be wrong by the chord error.

### Files

| ID  | Requirement                                                                                                                  | Priority |
|-----|------------------------------------------------------------------------------------------------------------------------------|----------|
| F-1 | Load STEP (.step, .stp) AP203/AP214/AP242, single parts (an assembly file loads flattened as one part; assembly tools in v2) | Must     |
| F-2 | Load PDF prints, multi-page                                                                                                  | Must     |
| F-3 | Load DXF prints (2D)                                                                                                         | Must     |
| F-4 | Load images: PNG, JPG, WebP, GIF, SVG                                                                                        | Must     |
| F-5 | Show each print in a Prints tab with pan, pinch-zoom and page switching                                                      | Must     |
| F-6 | Load IGES and BREP (same import library supports them)                                                                       | Could    |
| F-7 | Optional downscale/re-encode of images to save URL budget                                                                    | Should   |
| F-8 | Load any model or print from an https URL instead of embedding it (see Files by URL)                                         | Must     |

### 3D viewer

| ID  | Requirement                                                                    | Priority |
|-----|--------------------------------------------------------------------------------|----------|
| V-1 | Orbit, pan, zoom with mouse and touch (one-finger orbit, two-finger pan/pinch) | Must     |
| V-2 | View cube or buttons for standard views (front, top, right, iso)               | Must     |
| V-3 | Orthographic and perspective toggle; ortho default for measuring               | Must     |
| V-4 | Edge outlines drawn over shaded faces                                          | Must     |
| V-5 | Section plane on X/Y/Z or on a picked face, draggable offset                   | Should   |
| V-6 | Assembly tree: show, hide, isolate, make transparent                           | v2       |
| V-7 | Saved views authored by the designer, listed for the machinist                 | Should   |
| V-8 | Exploded view for assemblies                                                   | v2       |

### Measurement tools

| ID   | Measurement          | Picks                          | Output                                                        |
|------|----------------------|--------------------------------|---------------------------------------------------------------|
| M-1  | Hole / boss          | 1 cylindrical face             | Diameter, axis, depth to bottom face if planar                |
| M-2  | Face-to-face         | 2 planar faces                 | Distance if parallel, else angle                              |
| M-3  | Edge length          | 1 edge                         | Length; radius and arc angle if circular                      |
| M-4  | Point to point       | 2 vertices or snapped points   | Distance plus dX, dY, dZ                                      |
| M-5  | Point / axis to face | Vertex or hole axis + plane    | Perpendicular distance (e.g. hole center from datum)          |
| M-6  | Hole to hole         | 2 cylindrical faces            | Center-to-center distance along a chosen plane                |
| M-7  | Fillet / round       | 1 toroidal or cylindrical face | Radius                                                        |
| M-8  | Angle                | 2 faces or 2 edges             | Included angle                                                |
| M-9  | Bounding box         | Whole part                     | Overall X, Y, Z stock size                                    |
| M-10 | Datum                | 1 face                         | Set as reference zero; later picks report coordinates from it |

Measurement behavior:

- The package opens in the units and precision the author set. The viewer can switch between mm and inch at any time; the switch lasts only for that viewing and doesn't change the package.

- The app classifies the pick and suggests the right measurement, so a single tap on a hole shows its diameter.

- Results show as a 3D dimension line with a label, plus a result card listing all values.

- Temporary measurements clear on tap-away; a machinist can pin any of them into a reply (see Machinist replies).

### Callouts (Author mode)

| ID  | Requirement                                                                                                   | Priority |
|-----|---------------------------------------------------------------------------------------------------------------|----------|
| C-1 | Turn any measurement into a callout with a numbered balloon                                                   | Must     |
| C-2 | Note text per callout (plain text, about 500 characters)                                                      | Must     |
| C-3 | Optional tolerance fields: +/- or limit, and a free-text spec (e.g. thread, finish)                           | Should   |
| C-4 | Callout list panel; tapping one flies the camera to it and highlights the geometry                            | Must     |
| C-5 | Free note pinned to a point on the model (no measurement)                                                     | Must     |
| C-6 | Pins on prints: place a balloon at a point on a PDF/DXF/image page, linked to a 3D callout                    | Should   |
| C-7 | Severity color tag (info, check, critical)                                                                    | Could    |
| C-8 | Callouts store the geometry reference and the computed value, so the value shows even if re-measurement fails | Must     |

### Machinist replies (View mode)

Machinists answer back without an account: a reply is a complete package holding the original files and callouts plus the machinist's annotations.

| ID  | Requirement                                                                                                        | Priority |
|-----|--------------------------------------------------------------------------------------------------------------------|----------|
| R-1 | Add a note pinned to a point on the model or on a print                                                            | Must     |
| R-2 | Pin any measurement into the reply, with an optional note                                                          | Must     |
| R-3 | Reply to a specific callout (e.g. "C3: can this be 6.40?")                                                         | Must     |
| R-4 | Name or initials field on each reply                                                                               | Should   |
| R-5 | **Send reply** opens the same share panel and copy formats as the designer's                                       | Must     |
| R-6 | When the designer opens a reply, reply items show in a distinct color, listed under the callouts, each with fly-to | Must     |
| R-7 | The designer can answer, which saves a new revision of the package                                                 | Should   |

A reply always carries the complete package, so the designer never needs anything saved from earlier. It goes out through the same share panel: as a link when it fits, otherwise as an HTML file containing the complete app.

## Sharing and delivery

The app picks the delivery mode from the compressed package size: link mode when it fits the chosen URL tier, HTML file mode when it does not. The designer can always force HTML export.

### Link mode

- The package goes in the URL **fragment** (after `#`), e.g. `https://cadshare.example/v#1.<payload>`. Browsers never send the fragment to the server, so the static host never sees the model, and any static host works.

- **Copy link** writes three clipboard formats at once with the async Clipboard API (`ClipboardItem`):

  - `text/html`: `<a href="…">Part 1234 Rev B — 3 callouts</a>`, so pasting into email, Teams, Slack or Docs shows a titled hyperlink, not the raw URL.

  - `text/plain`: the bare URL, as a fallback.

- Extra copy buttons: **Markdown** (`[Part 1234 Rev B](url)`) for blogs, wikis and AI chats, and **QR code** for links short enough to scan (shop-floor use: scan from the designer's screen or a printed traveler).

- The link title defaults to the STEP file name and callout count; the designer can edit it.

### HTML file mode

The export is a single `.html` file that works offline from `file://`. It always contains the complete app: viewer code, the STEP import WASM, only the print libraries the package uses, and the compressed package. Estimated size is about 10 MB plus the package (to measure in the spike).

File-mode constraints:

- WASM and Web Workers can't be fetched from `file://`, so the full export inlines WASM as base64 and starts workers from `Blob` URLs.

- The package is stored in a `<script type="application/octet-stream" id="pkg">` block as base64, so the HTML parser doesn't touch it.

- The file opens read-only in View mode, with an **Open in Author mode** button that re-imports the package for editing.

### Password protection (Must, v1)

Password protection is on by default, and the designer can turn it off per share (for example, for a public blog embed). A protected package is encrypted in the browser before encoding, so a leaked link or file shows nothing without the password.

| ID  | Requirement                                                                                                                                                                     | Priority |
|-----|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|----------|
| P-1 | The share panel has a password field, on by default; the designer may switch it off. With a password set, the package is encrypted before it becomes a link, embed or HTML file | Must     |
| P-2 | For a protected package, the viewer asks for the password before decoding anything; nothing renders without it                                                                  | Must     |
| P-3 | A wrong password shows a clear message and lets the user retry                                                                                                                  | Must     |
| P-4 | The password never appears in the link, file name or embed code; the share panel reminds the designer to send it by a different channel                                         | Must     |
| P-5 | Replies to a protected package are encrypted too, with the original password by default                                                                                         | Must     |
| P-6 | Strength meter and a "generate passphrase" button                                                                                                                               | Should   |

Crypto details:

- AES-256-GCM via WebCrypto; key from PBKDF2-HMAC-SHA256 with 600,000 iterations (the OWASP recommendation), a random 16-byte salt and a random 12-byte IV per package.

- Salt, IV and iteration count sit in the package header, so the count can rise later without breaking old links.

- Overhead is about 44 bytes (salt, IV, auth tag), roughly 60 URL characters.

- With no server there is no lockout: anyone holding the link can guess passwords offline. Strength guidance (P-6) is therefore the main defense.

- A forgotten password can't be recovered.

### Embedding

- **Copy embed code** produces `<iframe src="https://cadshare.example/embed#1.<payload>" width="100%" height="480" allow="fullscreen" loading="lazy"></iframe>`.

- The `/embed` route hides author tools, shows a compact toolbar and an **Open full screen** button.

- In AI chat answers, a Markdown link is what most chat UIs render reliably. An inline viewer works only where the AI can output an HTML page or artifact that allows iframes. The spec treats AI embedding as "Markdown link everywhere, iframe where supported".

### Future: short links (not in v1)

v1 stays fully static. A URL shortener API is planned later, and the package format leaves room for it without breaking existing links.

- **API key**: a shortener's key can't be sent to the client, because anyone could read it from the page and use it. A key-holding proxy is ruled out because nothing will be hosted, so short links can only use a shortener that accepts requests without an API key.

- **Length cap**: each shortener has its own maximum long-URL length; check it against the tier table before choosing a provider.

- **Privacy**: the shortener stores the full long URL, model included. Planned mitigation: encrypt the package, shorten only the encrypted link, and put the decryption key in the short link's own `#fragment`, which the shortener never receives. Browsers generally keep a fragment across a redirect; verify per provider.

### Future: live collaboration over WebRTC (not in v1, scope to be defined)

A later version can generate a session link that connects designer and machinist peer-to-peer over WebRTC, for live shared views, callouts and measurements. Requirements aren't defined yet; these constraints should shape them:

- **Signaling**: peers must exchange connection offers before WebRTC connects. With nothing hosted, the handshake is manual: the designer's app makes an offer link or QR code, and the machinist's app returns an answer link or QR code.

- **NAT traversal**: Google's free public STUN servers (stun.l.google.com:19302 and stun1 to stun4) handle most networks. Google offers no free TURN relay, so peers behind strict corporate or shop firewalls may fail to connect; the app must detect that and fall back to sending a normal package link.

- **Data**: the model never needs to stream, since both peers can already hold the package. Only camera state, selections and annotations travel over the data channel, so traffic stays small.

- **Format reuse**: live annotations can use the same shapes as `callouts` and `replies`, so a session can be saved as a normal package at the end.

## Data format

Every share is one binary **package**: a JSON manifest plus the original files, compressed together as one stream, then base64url-encoded for links. Link mode and HTML mode carry the same bytes, so a package can move between them freely.

### Encoding pipeline

1.  Build the container: `[u32 manifest length][manifest UTF-8 JSON]` then, for each file, `[u32 length][bytes]`.

2.  Compress the whole container as one stream, so the manifest and STEP text share one dictionary.

3.  Encrypt with AES-GCM (WebCrypto), key from the password via PBKDF2 (see Password protection).

4.  Prefix a 2-byte header: format version, codec ID, flags (encrypted, has-images).

5.  Base64url-encode (no padding) for the URL fragment or the HTML script block.

Decoding runs the same steps in reverse. The viewer keeps every past format version's decoder, so old links never break.

### Compression

| Codec                          | How                                                | Notes                                                          |
|--------------------------------|----------------------------------------------------|----------------------------------------------------------------|
| deflate-raw (v1 default)       | Native `CompressionStream` / `DecompressionStream` | No library to ship; supported in all current major browsers    |
| Brotli or Zstandard (optional) | WASM module, lazy-loaded                           | Typically smaller on text like STEP; benchmark before adopting |

- Images (PNG, JPG, WebP) are already compressed and gain almost nothing; they are the main thing that pushes a package out of link mode. The size meter should say so and offer downscaling.

- Optional **STEP minify** (Should): strip comments and redundant whitespace and renumber entity IDs. Geometry stays identical; the file text does not, so it is off by default.

### Manifest (sketch)

``` json
{
  "v": 1,
  "title": "Part 1234 Rev B",
  "units": { "display": "in", "decimals": 4 },
  "files": [
    { "id": "f0", "name": "1234_revB.step", "type": "step", "bytes": 184233, "sha": "9f2c41ab" },
    { "id": "f1", "name": "1234_revB.pdf", "type": "pdf", "bytes": 96120, "sha": "0b7e5d10" }
  ],
  "callouts": [
    {
      "n": 1,
      "kind": "hole",
      "refs": [{ "file": "f0", "face": 87, "p": [12.7, 4.0, 0], "nrm": [0, 0, 1] }],
      "value": { "dia": 6.35, "depth": 12.0 },
      "tol": "+0.013/-0.000",
      "note": "Ream after heat treat",
      "pin": { "file": "f1", "page": 1, "xy": [0.42, 0.61] }
    }
  ],
  "views": [{ "name": "Bore side", "cam": [0, 0, 120], "target": [0, 0, 0], "ortho": true }]
}
```

Geometry references:

- `face` is the importer's face index, which is repeatable for the same file and importer version.

- A point `p` and normal `nrm` are stored as a fallback, so a future importer can re-find the face by nearest-surface search.

- `value` stores the measured number, so a callout still reads correctly even if its geometry can't be re-resolved (requirement C-8).

### Reply packages

- A reply is a complete, normal package: the original files and callouts, plus a `replies` array.

- Each reply item is shaped like a callout, plus `by` (name or initials, typed per reply), `re` (callout number, optional) and `at` (timestamp).

- Replies stack: when the designer answers, the new package keeps the earlier replies, so the whole conversation travels with the part.

### Files by URL

Any model or print can be referenced by URL instead of embedded, so the link carries only the manifest: file references, callouts, notes, views and replies. Such a link is usually small enough for the Email and chat tier whatever the model's size.

- **Manifest entry**: `{ "id": "f0", "name": "1234_revB.step", "type": "step", "url": "https://…", "sha256": "…", "bytes": 184233 }`. An entry without `url` is embedded.

- **Adding**: the designer pastes an https URL, or drops a file and switches it to "reference by URL". The app downloads it once to confirm it loads and to record its hash and size.

- **Opening**: the viewer downloads each referenced file with its own loading indicator. If the hash doesn't match, it warns that the file has changed since the callouts were made, so callouts may point at the wrong geometry; the user can continue or stop.

- **Cross-origin downloads**: the host must allow them (send `Access-Control-Allow-Origin`). Files are meant to live on static file hosting such as GitHub Pages or Cloudflare Pages, not cloud-drive share links. On Cloudflare Pages the header goes in a `_headers` file; GitHub Pages behavior is confirmed in the M0 spike. A blocked download names the file and the reason, and offers "pick this file from your device", matched by hash.

- **Passwords**: the password protects the link's contents, not a file at a public URL. The app can export an encrypted copy of a file for hosting, with the same password and format; the viewer decrypts it after download.

- **HTML export**: referenced files can stay as URLs, or be downloaded and embedded so the file works offline.

- **No storage**: downloaded files stay in memory only, like everything else.

- Only https URLs are accepted.

## Size budgets

The limit that matters is the channel the link travels through, not the browser. Chromium accepts URLs up to 2 MB and Firefox's standard limit is 1 MB, but Outlook desktop caps links at 8,192 characters (2,084 on older builds), and Teams visually truncates long links. So the app sizes packages against delivery tiers rather than one "max URL".

| Tier           | URL length (chars) | Compressed payload | Raw STEP that fits (est. at 5:1) | Safe for                                                                 |
|----------------|--------------------|--------------------|----------------------------------|--------------------------------------------------------------------------|
| QR             | up to ~1,500       | ~1.1 KB            | ~5 KB                            | Scanning from a screen or printed traveler                               |
| Anywhere       | up to 2,000        | ~1.5 KB            | ~7 KB                            | SMS, older Outlook, bookmarks, browser history                           |
| Email and chat | up to 8,000        | ~5.9 KB            | ~30 KB                           | Current Outlook, Gmail, Slack, Teams (clickable even if shown truncated) |
| Browser only   | up to 64,000       | ~48 KB             | ~240 KB                          | Embeds, links on web pages, rich-link paste; test each messenger         |
| Above 64,000   | —                  | —                  | —                                | Export HTML                                                              |

How the numbers work:

- Base64url turns every 3 bytes into 4 characters, so URL characters ≈ 1.33 × compressed bytes, plus about 40 characters for the domain and path.

- The 5:1 STEP compression ratio is an assumption. Benchmark it on 20 or more real customer parts before setting final tier defaults.

- Most single machined parts will land in the HTML tier unless STEP minify and Brotli/Zstd give big gains. That makes HTML export a core feature, not a fallback, and makes a benchmark the first engineering task.

### Share panel

After compressing, the app lists every way to send the package and marks whether it fits, so neither the designer nor the machinist needs to know the limits. The same panel serves replies.

| Channel                   | Tier needed    | Output offered                       |
|---------------------------|----------------|--------------------------------------|
| QR code                   | QR             | QR image to show or print            |
| Text message              | Anywhere       | Plain link                           |
| Email                     | Email and chat | Rich hyperlink                       |
| Teams or Slack            | Email and chat | Rich hyperlink                       |
| Web page, blog or AI chat | Browser only   | Embed code, Markdown link            |
| HTML file                 | Any size       | Complete app with the package inside |

- Each row shows fits or doesn't fit; the smallest-tier channel that fits is preselected.

- For a channel that doesn't fit, the panel says what would make it fit, with sizes ("Downscale print.png to 1200 px: saves 41 KB, fits Email").

- A breakdown bar shows each file's share of the compressed payload.

- Tier limits live in one config table, so they can be tuned after the benchmark.

## Architecture and tech stack

The app is a static single-page app with heavy work in Web Workers: decode and decompress, STEP import, then render with three.js. Each file-type library is lazy-loaded, so a STEP-only package never downloads the PDF or DXF code.

![data flow · 3 sources, 1 codec, 4 importers, 2 viewers](images/architecture-data-flow.png)

Every source decodes through the same codec; only the importers a package needs are loaded, and author mode encodes the result back into a link or HTML file.

| Layer                        | Choice                                                                                                                                                                | Why / notes                                                                                                                                                                |
|------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 3D rendering                 | three.js (WebGL)                                                                                                                                                      | Mature, mobile-capable; most browser CAD viewers use it                                                                                                                    |
| STEP import                  | [occt-import-js](https://github.com/kovacsv/occt-import-js) (OpenCascade compiled to WASM)                                                                            | Runs fully in the browser; reads STEP, IGES, BREP; powers the Online 3D Viewer. Returns per-face mesh ranges, not analytic surfaces (see below). LGPL-2.1, about 8 MB WASM |
| Exact geometry for measuring | To decide in a spike: [@tx-code/occt-js](https://www.pkgstats.com/pkg:@tx-code/occt-js), a custom opencascade.js build, or a small JS reader of STEP surface entities | Must give surface type and parameters per face (plane, cylinder radius and axis, cone, torus) and edge curves                                                              |
| PDF                          | pdf.js (Mozilla)                                                                                                                                                      | Standard in-browser PDF renderer; lazy-loaded                                                                                                                              |
| DXF                          | [dxf-viewer](https://github.com/vagran/dxf-viewer)                                                                                                                    | WebGL via three.js, built for large real-world files, supports worker off-loading                                                                                          |
| Compression                  | Native Compression Streams API                                                                                                                                        | No library to ship                                                                                                                                                         |
| UI                           | Preact or Svelte (small runtime)                                                                                                                                      | Keeps the full HTML export small                                                                                                                                           |
| Build                        | Vite; a second target bundles everything into one HTML template for export                                                                                            | The export step injects the package into that template in the browser                                                                                                      |
| Hosting                      | GitHub Pages or Cloudflare Pages, static files only                                                                                                                   | No backend; fragment data never reaches the host                                                                                                                           |
| Offline                      | Export the HTML file for offline use; the web app caches nothing                                                                                                      | No browser storage, by design                                                                                                                                              |

### Self-hosted dependencies

The app's own code and assets use no CDNs or third-party hosts. The only outside requests are downloads of model and print files a designer chose to reference by URL. Every file it needs ships with the app: on the static host in link mode, and inlined in the HTML export.

- Libraries (three.js, the OpenCascade WASM, pdf.js and its worker, dxf-viewer, the QR generator, the UI framework) are installed from npm at build time and bundled into the app's own files.

- Assets the libraries usually fetch from elsewhere are bundled too: pdf.js character maps and standard fonts, DXF text fonts, and the UI fonts and icons.

- Library settings that point at remote URLs (for example pdf.js `cMapUrl` and `standardFontDataUrl`) are set to local paths.

- The build fails if any bundled file references an external URL, and an end-to-end test loads the app with network access to other hosts blocked.

Exact-geometry gap: occt-import-js returns triangles grouped by B-rep face, which is enough for picking and highlighting but not for true diameters. The measurement engine needs each face's analytic surface. That is the top technical risk, and the spike below decides the library.

Licensing: OpenCascade is LGPL-2.1. Shipping it inside a single HTML export likely still complies if the WASM stays a separable module users could replace, but confirm with counsel before launch.

## Mobile and shop-floor UX

View mode is designed for a phone held in one hand at the machine, often with gloves or coolant on the fingers.

- **Touch targets** at least 48 px; primary actions in a bottom bar within thumb reach.

- **Picking**: a tap selects the nearest face or edge within a forgiving radius. A long-press shows a magnifier loupe for precise picks. Edges and vertices snap.

- **One-tap measuring**: tapping a hole shows its diameter right away; a second tap adds a second pick for distance or angle.

- **Big readout**: the current result shows in large type (at least 24 px) in a result card, readable at arm's length.

- **Callout list** as a bottom sheet; swipe up to expand, tap to fly to.

- **Keep screen awake** toggle (Screen Wake Lock API), on by default in View mode.

- **Shop theme**: high-contrast dark theme by default on phones; light theme available.

- **Orientation**: works in portrait and landscape; tablets show viewer and prints side by side.

- **Fast first view**: show a progress bar during import; show the bounding box and callout list before the mesh finishes.

- **Units badge** always visible, so nobody reads mm as inches.

## Non-functional requirements

### Performance targets (to confirm in benchmark)

| Metric                                          | Target           | Device                                     |
|-------------------------------------------------|------------------|--------------------------------------------|
| App shell interactive (no cache, 4G)            | under 3 s        | Mid-range phone, 2023 or newer             |
| 1 MB STEP imported and shown                    | under 5 s        | Same                                       |
| Measurement result after tap                    | under 100 ms     | Same                                       |
| Frame rate while orbiting a 200k-triangle model | 30 fps or better | Same                                       |
| Memory ceiling                                  | under 500 MB     | iPhone Safari (tabs above this get killed) |

### Responsiveness: the app never freezes

- All heavy work runs in Web Workers: STEP import and tessellation, PDF and DXF parsing, compression and decompression, encryption and key derivation, base64 encoding, HTML export assembly and file downloads.

- The main thread only renders and handles input. No task on it may run longer than 50 ms, the threshold browsers use for "long tasks".

- Any operation that can take over 300 ms shows a loading animation naming its stage (Downloading, Decrypting, Decompressing, Importing model, Building view), with a progress bar when the size is known.

- Each file loads independently: the 3D view stays usable while prints or other files are still loading.

- Long operations can be cancelled.

- Large meshes go to the GPU in chunks, so the first frame never stalls.

### Accuracy

- Measurements use double precision from the B-rep and match the source CAD to within 0.001 mm on a test suite of reference parts.

- Values display rounded to the chosen decimals, never truncated.

- A one-time notice states that values are nominal model dimensions, and that the drawing and tolerances govern.

### Privacy and IP

- No upload, no analytics, no third-party scripts at runtime, and no browser storage: no cookies, localStorage, IndexedDB, Cache API or service worker. All state lives in the link or the HTML file.

- Anyone holding a link or file can open the model. Password encryption (Must, v1) protects packages sent through channels the designer doesn't control.

- Content Security Policy limited to the app's own origin (`default-src 'self'`, plus `blob:` for workers and `'wasm-unsafe-eval'` for WASM), so no CDN or third-party code can load. The one exception is `connect-src https:`, which lets the viewer download model and print files the designer chose to reference by URL; scripts, styles, fonts and WASM still load only from the app itself. It is set with a `<meta http-equiv>` tag, because GitHub Pages can't send custom headers; on Cloudflare Pages it can also go in a `_headers` file.

### Browser support

- Chrome and Edge 80+, Firefox 113+, Safari and iOS Safari 16.4+ (the first versions with Compression Streams in all three engines).

- WebGL2 required; show a clear message if not available.

### Accessibility

- Keyboard navigation for all panels in Author mode; callout list and results readable by screen readers.

- Color is never the only signal (severity tags also carry an icon or word).

## Risks and milestones

### Risks

| Risk                                                                  | Impact                           | Mitigation                                                                                       |
|-----------------------------------------------------------------------|----------------------------------|--------------------------------------------------------------------------------------------------|
| No in-browser library gives exact face geometry cleanly               | Measurements wrong or impossible | Spike first (milestone 0); fallback is a JS reader of STEP surface entities mapped to face order |
| Real STEP files are too big for link mode                             | Link sharing rarely usable       | Benchmark early; STEP minify and Brotli/Zstd; make HTML export first-class                       |
| iPhones may not run a local HTML file well from Files or Mail preview | Machinist can't open exports     | Test on iOS early; add an "Open in Safari" instruction page in the export                        |
| Corporate email filters block .html attachments                       | Export never arrives             | Offer a .zip export; document Teams/Drive sharing                                                |
| Link rewriting (e.g. Outlook Safe Links) lengthens URLs               | Links near a tier edge break     | Leave a margin of 10% or more under each tier                                                    |
| Large models exhaust phone memory                                     | Tab crashes                      | Decimate display mesh, keep B-rep for measuring, warn above a size threshold                     |
| LGPL obligations of OpenCascade                                       | Legal exposure                   | Counsel review; keep WASM a separate, replaceable module                                         |

### Milestones

1.  **Spike (1–2 weeks).** Pick the exact-geometry library; benchmark compression on 20+ real parts; test local HTML opening on iOS and Android. Exit: library chosen, tier limits set.

2.  **Viewer MVP.** Single-part STEP load, orbit/pan/zoom, M-1 to M-4 measurements, units, View mode on phones.

3.  **Sharing.** Package format v1, password encryption, link mode with rich copy, share panel, Full HTML export.

4.  **Authoring and replies.** Callouts with notes and tolerances, callout list, saved views, machinist replies.

5.  **Prints.** PDF, DXF and image tabs with linked pins.

6.  **Polish.** Embed route, QR, section plane.

7.  **v2.** Assemblies (tree, isolate, exploded view), the short-link service, and live collaboration over WebRTC once its scope is set.

### Milestone process

Every milestone ends with the same three steps, in this order. A milestone is complete only when all three are done.

1.  **Automated testing, run by the AI agent.** Unit tests (codec golden vectors, measurement reference values), Playwright end-to-end tests in Chromium, Firefox and WebKit with outside hosts blocked, the no-external-URL build check, the no-browser-storage check, the never-freezes check (no main-thread task over 50 ms), screenshot comparisons against approved images, and load-time measurement with emulated phone CPU and network. Any failure blocks the milestone.

2.  **Manual testing, by a person, for what automation can't judge.** The agent writes a checklist of only these items, for example:

    - Opening links and HTML files on a real iPhone and Android phone, including from email and messaging apps.

    - Touch feel: picking accuracy, the loupe, gestures, use with gloves.

    - Visual quality and readability at arm's length and in shop lighting.

    - Whether the model and its measurements match the source CAD.

3.  **Implementation report.** The agent updates `docs/IMPLEMENTED.md` in the repo.

### Implementation report (`docs/IMPLEMENTED.md`)

One Markdown file describes what the app does as of the latest milestone. Each milestone adds a new section at the top and keeps the earlier ones, so the file is also a running history.

| Section          | Contents                                                                                                     |
|------------------|--------------------------------------------------------------------------------------------------------------|
| Summary          | Milestone number and name, date, deployed URL, package format version                                        |
| Implemented      | Every spec requirement ID (F-1, M-4, P-2 …) marked Done, Partial or Not started, with one line on what works |
| Automated tests  | Passed and failed counts per suite, with a link to the CI run                                                |
| Manual checklist | The step 2 items, each marked Passed, Failed or Not yet tested, with tester and device                       |
| Known issues     | Bugs and limitations found, with severity                                                                    |
| Spec deviations  | Anything built differently from this spec, and why                                                           |
| Next             | What the next milestone adds                                                                                 |

The agent writes every section except the manual results, which the person fills in after testing. The milestone isn't complete while any manual item is Failed or Not yet tested.

## Sources

- [Chromium URL cap at IPC boundary (Simon Willison, URL limits investigation)](https://simonwillison.net/2025/Dec/23/url-limits-investigation/)

- [Outlook link limit raised from 2,084 to 8,192 characters (Microsoft)](https://support.microsoft.com/en-us/support/known-issues/outlook-error-cannot-send-this-item-when-replying-to-an-email)

- [Teams truncates long links in chat (Microsoft Q&A)](https://learn.microsoft.com/en-us/answers/questions/5793133/link-truncation)

- [Compression Streams supported in all browsers (web.dev)](https://web.dev/blog/compressionstreams)

- [occt-import-js](https://github.com/kovacsv/occt-import-js)

- [@tx-code/occt-js](https://www.pkgstats.com/pkg:@tx-code/occt-js)

- [dxf-viewer](https://github.com/vagran/dxf-viewer)
