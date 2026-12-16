import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain ESM helper shared with scripts/finalize-single.mjs
import { samplesJson, SAMPLE_DIR } from './scripts/sample-parts.mjs';

/**
 * Two outputs from one source (plan: "Every build produces both outputs"):
 *   --mode hosted  -> dist/          static site for GitHub Pages
 *   --mode single  -> dist-single/   one self-contained HTML file that runs from file://
 *   --mode web     -> dist-web/      the web viewer for .web.ppart.html files: the single file without its
 *                                    four big pieces, which it downloads from portable.parts/web/ (webPieces)
 *   --mode cloud   -> dist-cloud/    Portable Parts Cloud's Pages site: the viewer plus the sign-in and
 *                                    My parts screens (cloud-web/), arranged by scripts/make-cloud-site.mjs
 *
 * In single mode every `?worker` import is rewritten to `?worker&inline`, so workers start
 * from Blob URLs (file:// can't fetch worker scripts). scripts/finalize-single.mjs then
 * inlines JS and CSS into index.html and pins them in the CSP with sha256 hashes.
 */
function inlineWorkersForSingleFile(enabled: boolean): Plugin {
  return {
    name: 'csv:inline-workers',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (!enabled || !source.endsWith('?worker')) return null;
      const resolved = await this.resolve(source.replace(/\?worker$/, ''), importer, { skipSelf: true });
      return resolved ? `${resolved.id}?worker&inline` : null;
    },
  };
}

/**
 * replicad-opencascadejs 1.2.1 (minified Emscripten glue) builds two kinds of functions from
 * strings, which a CSP without 'unsafe-eval' blocks. These closures do the same work:
 *  - Ec: Embind function wrappers (JS → C++ calls)
 *  - the emval method caller (C++ → JS calls)
 * The wasm URL lookup is removed too: the worker hands OpenCascade the WASM itself (instantiateWasm).
 * The build fails if any anchor is missing (e.g. after an upgrade).
 */
function replicadWithoutEval(): Plugin {
  const patches: { from: string; to: string; replacement: string }[] = [
    {
      from: 'var h=b.length;if(h<2)throw new U("argTypes array size mismatch! Must at least get return value and receiver (this) types!");',
      to: 'b=(new Function(q,n+"}\\n"))(...d);return ac(a,b)}',
      // a humanName, b argTypes, c classType, d invoker, e target fn, g isAsync.
      // kb = toWireType, cb = fromWireType, lb = destructor, yc = isVoid; Dc = needs destructor stack; Mb = runDestructors.
      replacement:
        'var h=b.length;if(h<2)throw new U("argTypes array size mismatch!");' +
        'var k=b[1]!==null&&c!==null,m=Dc(b),R_=!b[0].yc,T_=b,ne=h-2;' +
        'var F_=function(...A_){var D_=m?[]:null,W_=[e],tw,aw=new Array(ne);' +
        'if(k){tw=T_[1].kb(D_,this);W_.push(tw)}' +
        'for(var i_=0;i_<ne;++i_){aw[i_]=T_[i_+2].kb(D_,A_[i_]);W_.push(aw[i_])}' +
        'var rv=d(...W_);' +
        'if(m)Mb(D_);else for(var j_=k?1:2;j_<T_.length;++j_){var pw=j_===1?tw:aw[j_-2];if(T_[j_].lb!==null)T_[j_].lb(pw)}' +
        'if(R_)return T_[0].cb(rv)};return ac(a,F_)}',
    },
    {
      from: 'var h={toValue:Z};',
      to: 'c=(new Function(Object.keys(h),k))(...Object.values(h));',
      // c kind: 0 call, 1 method call on the handle, 2 construct, 3 value; g readers; e toReturnWire; gd emval_returnValue; jd getStringOrSymbol; Z toValue.
      replacement:
        'var K_=c,V_=b.yc;' +
        'c=function(handle,methodName,destructorsRef,args){var A_=g.map((m_,l_)=>m_(args+l_*8)),r_;' +
        'switch(K_){case 0:r_=Z(handle)(...A_);break;case 2:r_=new (Z(handle))(...A_);break;' +
        'case 3:r_=A_[A_.length-1];break;case 1:{var o_=Z(handle);r_=o_[jd(methodName)](...A_);break}}' +
        'if(!V_)return gd(e,destructorsRef,r_)};',
    },
    { from: 'new URL("replicad_single.wasm",import.meta.url)', to: '', replacement: '""' },
  ];
  return {
    name: 'csv:replicad-without-eval',
    enforce: 'pre',
    transform(code, id) {
      if (id.includes('?') || !/replicad-opencascadejs[\\/]dist[\\/]replicad_single\.js$/.test(id)) return null;
      let out = code;
      for (const p of patches) {
        const a = out.indexOf(p.from);
        const b = p.to ? out.indexOf(p.to, a) : a;
        if (a < 0 || b < 0 || b - a > 5000) this.error(`replicad glue changed: anchor "${p.from.slice(0, 40)}" not found`);
        out = out.slice(0, a) + p.replacement + out.slice(b + (p.to ? p.to.length : p.from.length));
      }
      if (/new Function/.test(out)) this.error('replicad glue still builds functions from strings');
      return { code: out, map: null };
    },
  };
}

/**
 * virtual:occt-wasm: where the STEP worker gets OpenCascade's WASM, always gzip-compressed (7.2 MB
 * instead of 22.9 MB, whatever the host's own compression).
 *   hosted build  -> a separate assets/occt-wasm-gz-*.bin file (fetched only when a STEP file is opened)
 *   dev server    -> served from memory at /@occt-wasm.gz
 *   single-file   -> null; finalize-single.mjs embeds it as base64 in <script id="occt-wasm">
 */
function occtWasm(mode: string, command: string): Plugin {
  const wasmPath = fileURLToPath(new URL('./node_modules/replicad-opencascadejs/dist/replicad_single.wasm', import.meta.url));
  let gz: Buffer | null = null;
  const gzipped = () => (gz ??= gzipSync(readFileSync(wasmPath), { level: 9 }));
  const ID = '\0virtual:occt-wasm';
  return {
    name: 'csv:occt-wasm',
    resolveId: (id) => (id === 'virtual:occt-wasm' ? ID : null),
    load(id) {
      if (id !== ID) return null;
      if (mode === 'single' || mode === 'web') return 'export default null;';
      if (command === 'serve') return 'export default "/@occt-wasm.gz";';
      // .bin, not .gz: servers that see .gz may add Content-Encoding: gzip (the worker copes with both anyway).
      const ref = this.emitFile({ type: 'asset', name: 'occt-wasm-gz.bin', source: gzipped() });
      return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
    },
    configureServer(server) {
      server.middlewares.use('/@occt-wasm.gz', (_req, res) => {
        res.setHeader('Content-Type', 'application/gzip');
        res.end(gzipped());
      });
    },
  };
}

/**
 * Brotli (brotli-wasm 3.0.1, Apache-2.0) for the package codec (M0 decision): the same delivery as
 * OpenCascade — a gzipped asset in the hosted build, a gzip + base64 block in the single file
 * (scripts/finalize-single.mjs). The wasm-bindgen glue's default URL lookup is removed, since the
 * codec worker always hands it the bytes; without that, Vite would also emit the raw WASM.
 */
const BROTLI_WASM = fileURLToPath(new URL('./node_modules/brotli-wasm/pkg.web/brotli_wasm_bg.wasm', import.meta.url));
const BROTLI_GLUE = fileURLToPath(new URL('./node_modules/brotli-wasm/pkg.web/brotli_wasm.js', import.meta.url));

function brotliWasm(mode: string, command: string): Plugin {
  let gz: Buffer | null = null;
  const gzipped = () => (gz ??= gzipSync(readFileSync(BROTLI_WASM), { level: 9 }));
  const ID = '\0virtual:brotli-wasm';
  return {
    name: 'csv:brotli-wasm',
    resolveId: (id) => (id === 'virtual:brotli-wasm' ? ID : id === 'brotli-wasm-web' ? BROTLI_GLUE : null),
    load(id) {
      if (id !== ID) return null;
      if (mode === 'single' || mode === 'web') return 'export default null;';
      if (command === 'serve') return 'export default "/@brotli-wasm.gz";';
      const ref = this.emitFile({ type: 'asset', name: 'brotli-wasm-gz.bin', source: gzipped() });
      return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
    },
    transform(code, id) {
      if (id !== BROTLI_GLUE) return null;
      const anchor = "input = new URL('brotli_wasm_bg.wasm', import.meta.url);";
      if (!code.includes(anchor)) this.error('brotli-wasm glue changed: the WASM URL anchor is missing');
      return code.replace(anchor, "throw new Error('brotli-wasm: no WASM given');");
    },
    configureServer(server) {
      server.middlewares.use('/@brotli-wasm.gz', (_req, res) => {
        res.setHeader('Content-Type', 'application/gzip');
        res.end(gzipped());
      });
    },
  };
}

/**
 * CSP placeholders: removed in the hosted build (no inline code there), kept for
 * finalize-single.mjs in the single build. The dev server drops the CSP entirely,
 * because HMR injects inline scripts.
 */
function cspPlaceholders(mode: string, command: string): Plugin {
  return {
    name: 'csv:csp',
    transformIndexHtml(html) {
      if (command === 'serve') return html.replace(/<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/, '');
      if (mode === 'single' || mode === 'web') return html;
      return html.replace(/ CSP_SCRIPT_EXTRA/g, '').replace(/ CSP_STYLE_EXTRA/g, '');
    },
  };
}

/**
 * virtual:sample-parts: the Test parts menu list (scripts/sample-parts.mjs). The single-file build
 * gets it from an embedded JSON block instead (left out of HTML exports). The files are loaded by
 * URL from test-parts/; the dev server serves that folder from test-files/.
 */
function sampleParts(mode: string): Plugin {
  const ID = '\0virtual:sample-parts';
  return {
    name: 'csv:sample-parts',
    resolveId: (id) => (id === 'virtual:sample-parts' ? ID : null),
    load(id) {
      if (id !== ID) return null;
      // No Test parts menu in the single file (it embeds its own list) or in the cloud viewer.
      if (mode === 'single' || mode === 'web' || mode === 'cloud') return 'export default null;';
      return `export default ${samplesJson()};`;
    },
    configureServer(server) {
      server.middlewares.use(`/${SAMPLE_DIR}/`, (req, res, next) => {
        try {
          res.end(readFileSync(new URL(`./test-files/${decodeURIComponent((req.url ?? '').replace(/^\//, '').replace(/[?#].*$/, ''))}`, import.meta.url)));
        } catch {
          next();
        }
      });
    },
  };
}

/**
 * The web viewer's pieces (owner, 2026-12-15; src/web/pieces.ts): what the single file carries inside
 * and the web viewer downloads instead, only from portable.parts. Each file's name carries its checksum,
 * so it never changes and caches forever. The WASM pieces are stored gzip-compressed; the checksum is
 * of the content (after gzip is undone). scripts/make-site.mjs publishes dist-web/ at portable.parts/web/.
 */
export const WEB_BASE = 'https://portable.parts/web/';
interface WebPiece { file: string; source: Buffer; sha256: string }
let webPiecesCache: Record<string, WebPiece> | null = null;
function webPieces(): Record<string, WebPiece> {
  if (webPiecesCache) return webPiecesCache;
  const nm = (p: string) => fileURLToPath(new URL(`./node_modules/${p}`, import.meta.url));
  const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  const dxf = buildSync({
    entryPoints: [nm('dxf-parser/dist/index.js')],
    bundle: true,
    format: 'esm',
    minify: true,
    write: false,
    alias: { loglevel: fileURLToPath(new URL('./src/shims/loglevel.ts', import.meta.url)) },
  }).outputFiles[0].contents;
  const pieces: [string, Buffer, string, boolean][] = [
    ['brotli', readFileSync(BROTLI_WASM), 'brotli', true],
    ['occt', readFileSync(nm('replicad-opencascadejs/dist/replicad_single.wasm')), 'opencascade', true],
    ['pdf', readFileSync(nm('pdfjs-dist/build/pdf.min.mjs')), 'pdf', false],
    // A classic (IIFE) worker: a module worker from a Blob URL won't start in a page opened from a file
    // (no origin), and classic workers are how the offline viewer runs pdf.js's worker too.
    ['pdf-worker', Buffer.from(buildSync({ entryPoints: [nm('pdfjs-dist/build/pdf.worker.min.mjs')], bundle: true, format: 'iife', minify: true, write: false }).outputFiles[0].contents), 'pdf-worker', false],
    ['dxf', Buffer.from(dxf), 'dxf-parser', false],
  ];
  webPiecesCache = Object.fromEntries(
    pieces.map(([id, content, name, gz]) => {
      const sha256 = hash(content);
      // .bin, not .gz: servers that see .gz may add Content-Encoding: gzip.
      return [id, { file: `${name}-${sha256.slice(0, 12)}${gz ? '.wasm.bin' : '.mjs'}`, source: gz ? gzipSync(content, { level: 9 }) : content, sha256 }];
    }),
  );
  return webPiecesCache;
}
function webPiecesPlugin(enabled: boolean): Plugin {
  return {
    name: 'csv:web-pieces',
    generateBundle() {
      if (!enabled) return;
      for (const p of Object.values(webPieces())) this.emitFile({ type: 'asset', fileName: `pieces/${p.file}`, source: p.source });
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const single = mode === 'single';
  const web = mode === 'web';
  const cloud = mode === 'cloud';
  // The single file and the web viewer are built the same way; only the four big pieces differ.
  const oneFile = single || web;
  return {
    // The cloud site serves the viewer at /p/<id>, so its assets need absolute paths.
    base: cloud ? '/' : './',
    // dxf-parser's logger keeps its level in localStorage; the app uses no browser storage.
    resolve: {
      alias: {
        loglevel: fileURLToPath(new URL('./src/shims/loglevel.ts', import.meta.url)),
        // The web viewer downloads dxf-parser as a piece (src/web/dxfParser.ts).
        ...(web ? { 'dxf-parser': fileURLToPath(new URL('./src/web/dxfParser.ts', import.meta.url)) } : {}),
      },
    },
    plugins: [preact(), inlineWorkersForSingleFile(oneFile), cspPlaceholders(mode, command), replicadWithoutEval(), occtWasm(mode, command), brotliWasm(mode, command), sampleParts(mode), webPiecesPlugin(web)],
    define: {
      __BUILD_TARGET__: JSON.stringify(single ? 'single-file' : web ? 'web' : command === 'serve' ? 'dev' : 'hosted'),
      __WEB_PIECES__: web ? JSON.stringify(Object.fromEntries(Object.entries(webPieces()).map(([id, p]) => [id, { url: WEB_BASE + p.file, sha256: p.sha256 }]))) : 'null',
      __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
      __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0'),
    },
    worker: {
      // Classic (IIFE) workers: they work from Blob URLs in every target browser.
      format: 'iife',
      plugins: () => [replicadWithoutEval(), brotliWasm(mode, command)],
    },
    build: {
      outDir: single ? 'dist-single' : web ? 'dist-web' : cloud ? 'dist-cloud' : 'dist',
      emptyOutDir: true,
      target: ['es2020', 'chrome80', 'firefox113', 'safari16.4'],
      sourcemap: false,
      modulePreload: { polyfill: false },
      cssCodeSplit: !oneFile,
      assetsInlineLimit: oneFile ? Number.MAX_SAFE_INTEGER : 4096,
      rollupOptions: oneFile
        ? { output: { inlineDynamicImports: true } }
        : cloud
          ? { input: { viewer: fileURLToPath(new URL('./index.html', import.meta.url)), parts: fileURLToPath(new URL('./cloud-web/index.html', import.meta.url)), login: fileURLToPath(new URL('./cloud-web/login.html', import.meta.url)) } }
          : {},
      chunkSizeWarningLimit: 2000,
    },
  };
});
