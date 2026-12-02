import path from 'node:path';

import { defineConfig } from 'wxt';

const HARPER_WASM = path.join(
  import.meta.dirname,
  'node_modules/harper.js/dist/harper_wasm_bg.wasm',
);

export default defineConfig({
  srcDir: 'src',
  // Explicit imports keep every dependency visible to readers, the type checker, and the linter.
  imports: false,
  hooks: {
    // Ship Harper's WebAssembly at a fixed path (see src/engine/paths.ts) so the engine worker can
    // load it from the extension's own origin in both `pnpm dev` and production builds.
    'build:publicAssets': (_wxt, files) => {
      files.push({
        absoluteSrc: HARPER_WASM,
        relativeDest: 'harper.wasm',
      });
    },
  },
  manifest: ({ command }) => {
    // 'wasm-unsafe-eval' lets the engine compile its WebAssembly.
    // connect-src 'self' blocks every network request from extension pages.
    // During `pnpm dev` only, the pages must also reach WXT's local dev server for live reload.
    const connectSrc =
      command === 'serve' ? "'self' http://localhost:3000 ws://localhost:3000" : "'self'";
    return {
      name: 'localgrammar',
      description: 'Open source grammar and spelling checker that runs entirely on your device.',
      // Storage holds settings on this device. It needs no network access.
      permissions: ['offscreen', 'storage'],
      content_security_policy: {
        extension_pages: `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; connect-src ${connectSrc}`,
      },
    };
  },
});
