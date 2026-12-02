import { fileURLToPath } from 'node:url';

import { build } from 'vite';

// Playwright loads this module once per worker, so each worker bundles an editor at most once.
const bundles = new Map<string, Promise<string>>();

/** Bundles one of the editors in this directory, in memory, into a single classic script. */
export function bundleEditor(file: string): Promise<string> {
  let bundle = bundles.get(file);
  if (!bundle) {
    bundle = buildEditor(file);
    bundles.set(file, bundle);
  }
  return bundle;
}

async function buildEditor(file: string): Promise<string> {
  const result = await build({
    // Ignore the project's own config and .env files.
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: 'warn',
    define: { 'process.env.NODE_ENV': '"production"' },
    // Playwright sets NODE_ENV to "test", which would make Vite pick development builds.
    resolve: { conditions: ['module', 'browser', 'production'] },
    build: {
      write: false,
      rolldownOptions: {
        input: fileURLToPath(new URL(file, import.meta.url)),
        output: { format: 'iife' },
      },
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) =>
    'output' in item ? item.output : [],
  );
  const [script] = outputs;
  if (script?.type !== 'chunk' || outputs.length !== 1) {
    throw new Error(`Expected ${file} to bundle into one script`);
  }
  return script.code;
}
