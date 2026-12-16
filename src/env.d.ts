/// <reference types="vite/client" />

declare const __BUILD_TARGET__: 'hosted' | 'single-file' | 'web' | 'dev';
/** The web viewer's pieces on portable.parts (src/web/pieces.ts); null in every other build. */
declare const __WEB_PIECES__: Record<import('./web/pieces').PieceId, import('./web/pieces').PieceInfo> | null;
declare const __BUILD_TIME__: string;
declare const __APP_VERSION__: string;

/** URL of the gzipped OpenCascade WASM (hosted build, dev server), or null in the single-file build. */
declare module 'virtual:occt-wasm' {
  const url: string | null;
  export default url;
}

/** URL of the packed test parts (hosted build, dev server), or null in the single-file build. */
declare module 'virtual:sample-parts' {
  /** The Test parts list (dev server), or null: read from the page's JSON block (single-file build). */
  const list: unknown[] | null;
  export default list;
}

/** URL of the gzipped Brotli WASM (hosted build, dev server), or null in the single-file build. */
declare module 'virtual:brotli-wasm' {
  const url: string | null;
  export default url;
}

/** brotli-wasm's web glue (wasm-bindgen); aliased in vite.config.ts. */
declare module 'brotli-wasm-web' {
  export default function init(input: BufferSource | WebAssembly.Module): Promise<unknown>;
  export function compress(buf: Uint8Array, options?: { quality?: number }): Uint8Array;
  export function decompress(buf: Uint8Array): Uint8Array;
  export enum BrotliStreamResultCode {
    ResultSuccess = 1,
    NeedsMoreInput = 2,
    NeedsMoreOutput = 3,
  }
  export class DecompressStream {
    constructor();
    decompress(input: Uint8Array, outputSize: number): { buf: Uint8Array; code: number; input_offset: number; free(): void };
    free(): void;
  }
}
