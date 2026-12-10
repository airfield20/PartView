import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: {
    __BUILD_TARGET__: JSON.stringify('test'),
    __BUILD_TIME__: JSON.stringify('test'),
    __APP_VERSION__: JSON.stringify('test'),
  },
  plugins: [
    {
      // Node has no Vite workers or build-time WASM assets: modules that import them load with stubs.
      name: 'test-stubs',
      enforce: 'pre',
      resolveId(id) {
        if (id === 'virtual:brotli-wasm' || id === 'virtual:occt-wasm' || id === 'virtual:sample-parts') return '\0stub-null';
        if (id.endsWith('?worker')) return '\0stub-worker';
        return null;
      },
      load(id) {
        if (id === '\0stub-null') return 'export default null;';
        if (id === '\0stub-worker') return 'export default class { postMessage() {} addEventListener() {} terminate() {} };';
        return null;
      },
    },
  ],
  resolve: { alias: { loglevel: fileURLToPath(new URL('./src/shims/loglevel.ts', import.meta.url)) } },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
