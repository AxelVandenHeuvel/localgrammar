/** Where the engine files live inside the built extension. Both are produced by `wxt.config.ts`. */

/** The engine worker script, built from `src/entrypoints/engine-worker.ts`. */
export const ENGINE_WORKER_PATH = '/engine-worker.js';

/** Harper's WebAssembly binary, copied from the `harper.js` package at build time. */
export const HARPER_WASM_PATH = '/harper.wasm';
