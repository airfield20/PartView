/// <reference types="vite/client" />

declare const __BUILD_TARGET__: 'hosted' | 'single-file' | 'dev';
declare const __BUILD_TIME__: string;
declare const __APP_VERSION__: string;

declare module 'occt-import-js' {
  const occtimportjs: (options?: object) => Promise<unknown>;
  export default occtimportjs;
}
