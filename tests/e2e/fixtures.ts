import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { type BrowserContext, test as base, chromium } from '@playwright/test';

const EXTENSION_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../.output/chrome-mv3',
);

interface ExtensionFixtures {
  context: BrowserContext;
  extensionId: string;
}

/** Playwright fixtures that launch Chromium with the built extension loaded. */
export const test = base.extend<ExtensionFixtures>({
  // Playwright requires the object-destructuring pattern for fixture dependencies.
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
    });
    await use(context);
    await context.close();
  },
  extensionId: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const id = new URL(worker.url()).host;
    await use(id);
  },
});

export const expect = test.expect;
