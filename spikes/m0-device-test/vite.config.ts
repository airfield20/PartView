/**
 * M0 device test page: one self-contained HTML file (throwaway spike code).
 * Build: node spikes/m0-device-test/build.mjs  →  dist-m0/m0-device-test.html
 */
import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';

/**
 * replicad-opencascadejs 1.2.1 (minified Emscripten glue) builds two kinds of functions from
 * strings, which a CSP without 'unsafe-eval' blocks. These closures do the same work:
 *  - Ec: Embind function wrappers (JS → C++ calls)
 *  - the emval method caller (C++ → JS calls)
 * The wasm URL lookup is removed too: the page hands the WASM bytes over itself.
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
    name: 'm0:replicad-without-eval',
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

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  plugins: [replicadWithoutEval()],
  worker: { format: 'iife', plugins: () => [replicadWithoutEval()] },
  build: {
    outDir: fileURLToPath(new URL('../../dist-m0', import.meta.url)),
    emptyOutDir: true,
    target: ['es2020', 'chrome80', 'firefox113', 'safari16.4'],
    modulePreload: { polyfill: false },
    cssCodeSplit: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    rollupOptions: { output: { inlineDynamicImports: true } },
    chunkSizeWarningLimit: 100000,
  },
});
