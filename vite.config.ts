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
 * occt-import-js (Emscripten + Embind) builds its function wrappers with `new Function`,
 * which the CSP blocks (no 'unsafe-eval'). This swaps in a closure that does exactly what
 * the generated wrapper does (Embind's createJsInvoker template), so no code is evaluated
 * from strings. Fails the build if the library's code no longer matches, e.g. after an upgrade.
 */
function occtWithoutEval(): Plugin {
  // Each patch replaces the code from `from` up to and including `to`, searched after `anchor`.
  const patches = [
    {
      // Embind function wrappers (every call from JS into C++).
      anchor: 'function craftInvokerFunction(',
      from: 'var closureArgs=[humanName,throwBindingError,cppInvokerFunc,cppTargetFunc,runDestructors,argTypes[0],argTypes[1]];',
      to: 'var invokerFn=newFunc(Function,args)(...closureArgs);',
      replacement: `var expectedArgCount=argCount-2;var invokerFn=function(...a){
var destructors=needsDestructorStack?[]:null;var thisWired;var wired=[cppTargetFunc];
if(isClassMethodFunc){thisWired=argTypes[1]['toWireType'](destructors,this);wired.push(thisWired)}
var argsWired=new Array(expectedArgCount);
for(var i=0;i<expectedArgCount;++i){argsWired[i]=argTypes[i+2]['toWireType'](destructors,a[i]);wired.push(argsWired[i])}
var rv=cppInvokerFunc(...wired);
if(needsDestructorStack){runDestructors(destructors)}else{for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i){var param=i===1?thisWired:argsWired[i-2];if(argTypes[i].destructorFunction!==null){argTypes[i].destructorFunction(param)}}}
if(returns){return argTypes[0]['fromWireType'](rv)}};`,
    },
    {
      // emval method callers (C++ calling JS methods, e.g. building the result arrays).
      anchor: 'var __emval_get_method_caller=',
      from: 'var functionBody=',
      to: 'var invokerFunction=newFunc(Function,params)(...args);',
      replacement: `var invokerFunction=function(obj,func,destructorsRef,argsPtr){
var callArgs=kind===0?[obj]:[];var off=0;
for(var i=0;i<argCount;++i){callArgs.push(types[i].readValueFromPointer(argsPtr+off));off+=types[i].argPackAdvance}
var rv=kind===1?new func(...callArgs):func.call(...callArgs);
if(!retType.isVoid){return emval_returnValue(retType,destructorsRef,rv)}};`,
    },
  ];
  return {
    name: 'csv:occt-without-eval',
    transform(code, id) {
      // Only the library file itself, not Rollup's ?commonjs-* proxy modules for it.
      if (id.includes('?') || !/occt-import-js[\\/]dist[\\/]occt-import-js\.js$/.test(id)) return null;
      let out = code;
      for (const p of patches) {
        const anchor = out.indexOf(p.anchor);
        const a = anchor < 0 ? -1 : out.indexOf(p.from, anchor);
        const b = a < 0 ? -1 : out.indexOf(p.to, a);
        if (b < 0 || b - anchor > 4000) {
          this.error(`occt-import-js changed: "${p.anchor}" no longer matches the no-eval patch`);
        }
        out = out.slice(0, a) + p.replacement + out.slice(b + p.to.length);
      }
      if (/newFunc\(Function/.test(out)) this.error('occt-import-js still builds functions from strings after patching');
      return { code: out, map: null };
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
    plugins: [preact(), inlineWorkersForSingleFile(single), cspPlaceholders(mode, command), occtWithoutEval()],
    define: {
      __BUILD_TARGET__: JSON.stringify(single ? 'single-file' : command === 'serve' ? 'dev' : 'hosted'),
      __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
      __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0'),
    },
    worker: {
      // Classic (IIFE) workers: they work from Blob URLs in every target browser.
      format: 'iife',
      plugins: () => [occtWithoutEval()],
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
