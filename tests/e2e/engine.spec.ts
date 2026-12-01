/// <reference types="chrome" />
import type { Page } from '@playwright/test';

import type { CheckRequest, CheckResponse } from '../../src/engine/protocol';
import { expect, test } from './fixtures';

/** Sends a check request through the real extension messaging path, from an extension page. */
async function check(page: Page, text: string): Promise<CheckResponse> {
  return page.evaluate(
    (text) => chrome.runtime.sendMessage<CheckRequest, CheckResponse>({ type: 'check', text }),
    text,
  );
}

async function timed<T>(run: () => Promise<T>): Promise<{ result: T; ms: number }> {
  const start = performance.now();
  const result = await run();
  return { result, ms: performance.now() - start };
}

test('popup reports that the engine is running', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);

  await expect(page.locator('#engine-status')).toHaveAttribute('data-state', 'ready');
  await expect(page.locator('#engine-status-text')).toHaveText('Engine running locally');
});

test('checks text through the offscreen engine host', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);

  const text = 'Their is a problm with this sentance.';
  const cold = await timed(() => check(page, text));
  const warm = await timed(() => check(page, 'I went to the the store yesterday.'));
  const long = await timed(() => check(page, text.repeat(500)));
  test.info().annotations.push({
    type: 'latency',
    description: `cold ${cold.ms.toFixed(0)} ms, warm ${warm.ms.toFixed(0)} ms, 18KB ${long.ms.toFixed(0)} ms`,
  });

  expect(cold.result.ok).toBe(true);
  if (!cold.result.ok) return;
  const flagged = cold.result.issues.map((issue) => text.slice(issue.start, issue.end));
  expect(flagged).toEqual(expect.arrayContaining(['problm', 'sentance']));

  expect(warm.result.ok).toBe(true);
  expect(long.result.ok).toBe(true);
});

test('answers every check that arrives while the engine is starting', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  // The popup starts the engine as soon as it loads, so these checks race with its startup.
  await page.goto(`chrome-extension://${extensionId}/popup.html`, { waitUntil: 'commit' });

  const responses = await Promise.all(
    Array.from({ length: 20 }, (_, index) => check(page, `A problm, number ${String(index)}.`)),
  );
  expect(responses.filter((response) => !response.ok)).toEqual([]);
});

test('makes no network requests while checking', async ({ context, extensionId }) => {
  const external: string[] = [];
  context.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol !== 'chrome-extension:' && url.protocol !== 'data:') external.push(url.href);
  });

  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(page.locator('#engine-status')).toHaveAttribute('data-state', 'ready');
  expect((await check(page, 'A problm to check.')).ok).toBe(true);

  expect(external).toEqual([]);
});
