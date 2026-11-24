import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  // Explicit imports keep every dependency visible to readers, the type checker, and the linter.
  imports: false,
  manifest: {
    name: 'localgrammar',
    description: 'Open source grammar and spelling checker that runs entirely on your device.',
    permissions: ['offscreen'],
    content_security_policy: {
      // 'wasm-unsafe-eval' lets the engine compile its WebAssembly.
      // connect-src 'self' blocks every network request from extension pages.
      extension_pages:
        "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; connect-src 'self'",
    },
  },
});
