# Third-party notices

Portable Parts is licensed under the Apache License 2.0 (see `LICENSE` and `NOTICE`). The app bundles the libraries below; their full licence texts are in `licenses/`.

| Library | Version | Licence | Source | Licence text |
| --- | --- | --- | --- | --- |
| three.js | 0.180.0 | MIT | https://github.com/mrdoob/three.js | `licenses/three.txt` |
| Preact | 10.29.8 | MIT | https://github.com/preactjs/preact | `licenses/preact.txt` |
| PDF.js (`pdfjs-dist`) | 6.5.438 | Apache-2.0 | https://github.com/mozilla/pdf.js | `licenses/pdfjs-dist.txt` |
| brotli-wasm | 3.0.1 | Apache-2.0 | https://github.com/httptoolkit/brotli-wasm | `licenses/brotli-wasm.txt` |
| dxf-parser | 1.1.2 | MIT | https://github.com/gdsestimating/dxf-parser | `licenses/dxf-parser.txt` |
| OpenCascade.js build for replicad (`replicad-opencascadejs`) | 1.2.1 | LGPL-2.1-only | https://github.com/sgenoud/replicad (package `replicad-opencascadejs` on npm) | `licenses/replicad-opencascadejs.txt` |
| Lexend font (`@fontsource-variable/lexend`) | — | SIL Open Font License 1.1 | https://github.com/googlefonts/lexend | `licenses/lexend.txt` |

## About the LGPL component

The STEP engine (OpenCascade, compiled to WebAssembly by `replicad-opencascadejs`) is licensed under the GNU Lesser General Public License 2.1. It is used unmodified. In the single-file app it is stored as a separate, compressed block (`<script id="occt-wasm">`), so it can be replaced with another build of the same library. Its source is available from the project above and from the npm package.
