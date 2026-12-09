import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';

/**
 * Two outputs from one source (plan: "Every build produces both outputs"):
 *   --mode hosted  -> dist/          static site for GitHub Pages
 *   --mode single  -> dist-single/   one self-contained HTML file that runs from file://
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
 * CSP placeholders: removed in the hosted build (no inline code there), kept for
 * finalize-single.mjs in the single build. The dev server drops the CSP entirely,
 * because HMR injects inline scripts.
 */
function cspPlaceholders(mode: string, command: string): Plugin {
  return {
    name: 'csv:csp',
    transformIndexHtml(html) {
      if (command === 'serve') return html.replace(/<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/, '');
      if (mode === 'single') return html;
      return html.replace(/ CSP_SCRIPT_EXTRA/g, '').replace(/ CSP_STYLE_EXTRA/g, '');
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const single = mode === 'single';
  return {
    base: './',
    plugins: [preact(), inlineWorkersForSingleFile(single), cspPlaceholders(mode, command)],
    define: {
      __BUILD_TARGET__: JSON.stringify(single ? 'single-file' : command === 'serve' ? 'dev' : 'hosted'),
      __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
      __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0'),
    },
    worker: {
      // Classic (IIFE) workers: they work from Blob URLs in every target browser.
      format: 'iife',
    },
    build: {
      outDir: single ? 'dist-single' : 'dist',
      emptyOutDir: true,
      target: ['es2020', 'chrome80', 'firefox113', 'safari16.4'],
      sourcemap: false,
      modulePreload: { polyfill: false },
      cssCodeSplit: !single,
      assetsInlineLimit: single ? Number.MAX_SAFE_INTEGER : 4096,
      rollupOptions: single ? { output: { inlineDynamicImports: true } } : {},
    },
  };
});
