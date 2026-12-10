/// <reference types="vite/client" />

declare const __BUILD_TARGET__: 'hosted' | 'single-file' | 'dev';
declare const __BUILD_TIME__: string;
declare const __APP_VERSION__: string;

/** URL of the gzipped OpenCascade WASM (hosted build, dev server), or null in the single-file build. */
declare module 'virtual:occt-wasm' {
  const url: string | null;
  export default url;
}

/** URL of the packed test parts (hosted build, dev server), or null in the single-file build. */
declare module 'virtual:sample-parts' {
  const url: string | null;
  export default url;
}
