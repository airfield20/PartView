# Portable Part Format (PPF)

**Version 1 · Draft · 2026-12-14**

A Portable Part is one file, or one link, that carries a part: its 3D model, its prints and the callouts that tie them together. This document describes the format so anyone can read, write and build tools for it. The reference implementation is [Portable Parts](../README.md); where this text and the code disagree, the code (`src/codec/`) wins until the spec is updated.

This is a first draft, written to be edited. Sections marked *TODO* are known gaps.

## 1. Overview

A Portable Part has two layers:

1. **The package:** the part's data. It's binary: a 2-byte header, then a compressed container holding a JSON manifest and the files.
2. **The carrier:** how the package travels. Either:
   - a **`.ppart.html` file**, the Portable Parts viewer with the package inside, which any browser opens; or
   - a **link**, a viewer address with the package in the URL fragment (`#1.…`).

Both carriers hold the same package text: `1.` followed by the package bytes in base64url.

## 2. Package text

```
1.<base64url of the package bytes>
```

- `1.` is the format version and a dot.
- base64url is RFC 4648 §5 (`A–Z a–z 0–9 - _`), **without padding**.
- In a link, the package text is the whole URL fragment: `https://…/PortableParts.ppart.html#1.AQEb…`. Browsers never send the fragment to a server.

## 3. Package bytes

```
byte 0        format version: 1
byte 1        bits 0–3: compression codec
                0 = deflate-raw (RFC 1951)
                1 = Brotli (RFC 7932)
              bit 4 (0x10): encrypted          (reserved; see §8)
              bit 5 (0x20): contains images    (a hint for size display only)
byte 2…       the compressed container
```

A reader must reject a version it doesn't know, and an unknown codec, with a readable message.

## 4. Container (after decompression)

All lengths are **unsigned 32-bit little-endian**.

```
[u32 manifest length][manifest: UTF-8 JSON]
[u32 file length][file bytes]     ← one per embedded file, in manifest order
[u32 file length][file bytes]
…
```

- Only **embedded** files have bytes here. Files with a `url` (§5.2) are fetched from that address and take no space.
- The number of embedded files, and each file's length, must match the manifest. A reader rejects a package where they don't.

## 5. Manifest

UTF-8 JSON. Writers should keep the key order below, so the same part always encodes to the same bytes. Readers must ignore keys they don't know.

```json
{
  "v": 1,
  "title": "Flange rev B",
  "units": { "display": "mm", "decimals": 3 },
  "files": [ … ],
  "views": [ … ],
  "start": { … },
  "callouts": [ … ],
  "notepad": "…",
  "brand": { … },
  "origin": { "p": [0, 0, 0], "label": "Corner" },
  "defaultView": "model",
  "defaultSplit": true,
  "showcase": true,
  "replies": []
}
```

| Key | Required | Meaning |
| --- | --- | --- |
| `v` | yes | Manifest version: `1`. |
| `title` | yes | The part's title. |
| `units` | yes | How the viewer shows lengths: `display` is `"mm"` or `"in"`; `decimals` is 0–6. **All stored geometry is in millimetres** regardless. |
| `files` | yes | The part's files (§5.1). |
| `views` | yes | Named camera views (§5.3); may be empty. |
| `start` | no | The view the part opens on (§5.3). |
| `callouts` | yes | Callouts and notes (§5.4); may be empty. |
| `notepad` | no | The author's general notes, plain text, up to 4,000 characters. |
| `brand` | no | The author's `title`, `icon` (a `data:image/png` or `data:image/webp` URL) and `theme`. |
| `origin` | no | The zero point measurements are read from: `p` in mm, plus a `label`. Absent: the model's bounding-box corner at X, Y and Z minimum. |
| `defaultView` | no | What opens first: `"model"`, or a print's file `id`. |
| `defaultSplit` | no | `true`: the print in `defaultView` opens beside the model. Only meaningful when `defaultView` is a print. |
| `showcase` | no | `true`: opens in model-only view (just the model, its zero and the view cube). |
| `cloud` | no | Only in copies downloaded from Portable Parts Cloud: `{ "url": "https://cloud.portable.parts/p/<id>", "sha": "<64 hex>" }`, the part's link and the SHA-256 of the stored version. A reader may ask `https://cloud.portable.parts/api/parts/<id>/latest` (no cookies) for the current `sha` and say when a newer version exists. Readers ignore any other `url`. |
| `replies` | yes | Reserved for replies from the machinist. Write `[]`. |

### 5.1 Files

```json
{ "id": "f1", "name": "flange.step", "type": "step", "bytes": 48312 }
```

| Key | Meaning |
| --- | --- |
| `id` | Unique within the package; callouts and views refer to it. |
| `name` | Original file name. |
| `type` | `step` (3D model, ISO 10303-21: AP203, AP214, AP242), `pdf`, `dxf`, `image` (PNG, JPEG, WebP, GIF) or `drawing` (a drawing made from the model, stored as JSON; *TODO: document*). |
| `bytes` | Size of the file in bytes. |
| `sha256` | Optional: SHA-256 of the file, hex. |
| `url` | Optional: the file is **linked** and loaded from this address instead of being embedded. Relative addresses resolve next to the viewer page. Only relative, `http:` and `https:` addresses are allowed. |
| `fp` | Optional, with `url`: the linked file's fingerprint when it was added, so a reader can tell if it changed since. Format: `<size in bytes>-<cyrb53 hash in hex>`, the hash computed over the bytes four at a time (see `src/share/fingerprint.ts`; *TODO: write the algorithm out here*). |

A part has at most one `step` file; any number of prints.

### 5.2 Linked files

A linked file lets a Portable Part point at a STEP or print hosted elsewhere, so updating that file updates every copy. If its fingerprint no longer matches, a reader should hide the callouts placed on it and say why.

### 5.3 Views

```json
{ "name": "Opening view", "cam": [140, -160, 120], "target": [0, 0, 6], "ortho": true }
```

`cam` is the camera position and `target` the point it looks at, both in mm, Z up. `ortho` selects an orthographic camera; for one, `cam` is where a perspective camera would show the same size.

### 5.4 Callouts

```json
{
  "id": "c1", "n": 1, "kind": "measure", "tool": "hole",
  "refs": [ … ], "value": { … },
  "anchor": [-20, 0, 12], "note": "", "severity": "info",
  "view": { "cam": [ … ], "target": [ … ], "ortho": true },
  "by": "author",
  "pin": { "file": "f2", "page": 1, "xy": [0.33, 0.43], "off": [0, -0.17] },
  "name": "Ø40 bore, H7", "balloon": [-10, -80]
}
```

| Key | Meaning |
| --- | --- |
| `id`, `n` | Stable id, and the balloon number (1-based). |
| `kind` | `measure` or `note`. |
| `tool` | For a measurement: the tool that made it (`smart`, `hole`, `faces`, `edge`, `points`, `axisFace`, `holes`, `pattern`, `fillet`, `angle`, `box`, `datum`). |
| `refs` | What was picked on the model: faces, edges, vertices or kept points, with a pick point. *TODO: document the ref shape and how ids map to the STEP's topology.* |
| `value` | A snapshot of the measurement (title, main value, other values), so it shows even if the model can't be measured again. *TODO: document.* |
| `anchor` | Where the balloon's leader points, in mm. |
| `note` | Free text. |
| `tol` | Optional tolerance: `kind` `none`, `pm` (`plus`, `minus`) or `limit` (`upper`, `lower`), plus free text `spec`. |
| `severity` | `info`, `check` or `critical`. |
| `view` | The camera view the callout was made in. |
| `by` | `author` or `machinist`. |
| `pin` | Optional: the callout's place on a print. `file` id, `page` (1-based), `xy` as fractions of the page from the top left, optional `off` for where its balloon was dragged. |
| `name` | Optional display name. Absent: the measurement type and value. |
| `balloon` | Optional: where the 3D balloon was dragged, in screen pixels from the anchor. |
| `on3d` | `false`: the callout exists only on a print. |
| `outdated` | `true`: its file changed and the author kept it unchecked. |

## 6. The `.ppart.html` file

A `.ppart.html` file is the Portable Parts viewer (one self-contained HTML page) with the package text in a script block:

```html
<script type="application/octet-stream" id="pkg">1.AQEb…</script>
```

- The browser never runs this block; the viewer reads its text on load.
- To read a Portable Part **without** the viewer, find the element with `id="pkg"` and decode its text as in §2–§5.
- To write one, take any Portable Parts viewer page and insert or replace that block.
- File names end in `.ppart.html` (before the 2026-12-14 rename: `.PartView.html`).

### 6.1 The web file

A **web** file, named `<name>.web.ppart.html` so the name says it needs internet, carries the same package block, but in place of the whole viewer it opens `https://portable.parts/PortableParts.ppart.html?host=1` in a full-window frame. It needs an internet connection; the offline file above doesn't.

- On load, the framed viewer posts `{ "type": "ppart:ready" }` to the page around it. The page answers with `{ "type": "ppart:package", "text": "1.…" }`, sent by `postMessage` to the viewer's origin only. The page also sends it when the frame's `load` event fires; the viewer opens only the first package it receives, and only from the page that framed it.
- The package travels between the two windows in the browser, never to a server, like a link's fragment.
- Readers treat it like any `.ppart.html`: the package is in `<script id="pkg">`.
- Writers make the offline file by default; the web file is for showing a part where files the offline file's size can't be shown, such as a chat window.
- The exact page is in `src/share/smallExport.ts`; `site-src/tools/make-ppart.py` (published at https://portable.parts/tools/make-ppart.py) writes the same bytes.

## 7. Compatibility rules

- Readers must keep reading every published version. Links and files never expire because of a format change.
- New optional manifest keys may be added in version 1; readers ignore keys they don't know.
- A change that old readers can't handle safely gets a new format version (byte 0) and a new text prefix (`2.`).

## 8. Reserved: encryption

Bit 4 of byte 1 marks an encrypted package. Planned: AES-256-GCM, with the key derived from a password by PBKDF2-HMAC-SHA256 (600,000 iterations); the salt, IV and iteration count follow the header. Not yet specified or implemented. Readers must refuse an encrypted package they can't open, with a clear message.

## 9. Licence

This specification is part of Portable Parts and licensed under the Apache License 2.0, like the code. Anyone may implement it.
