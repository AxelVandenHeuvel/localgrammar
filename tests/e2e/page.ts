/// <reference types="chrome" />
import type { BrowserContext, Page } from '@playwright/test';

import { DEFAULT_SETTINGS, type Settings } from '../../src/settings/settings';

const URL = 'https://localgrammar.test/';

/** Opens a page with the given body on a fake website that never touches the network. */
export async function open(context: BrowserContext, body: string, headers = {}): Promise<Page> {
  await context.route(`${URL}**`, (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      headers,
      body: `<!doctype html><html lang="en"><title>Test</title><body>${body}</body></html>`,
    }),
  );
  const page = await context.newPage();
  await page.goto(URL);
  return page;
}

/** The underlines in plain text fields. */
export const marks = (page: Page) => page.locator('localgrammar-overlay .mark:visible');
export const popover = (page: Page) => page.locator('localgrammar-overlay .popover');

/** The text of each underline in rich text, by category. */
export function highlighted(page: Page): Promise<Record<string, string[]>> {
  return page.evaluate(() =>
    Object.fromEntries(
      Array.from(CSS.highlights, ([name, highlight]) => [
        name.replace('localgrammar-', ''),
        Array.from(highlight, String),
      ]),
    ),
  );
}

/** Moves the pointer over, or clicks, rich text that is underlined. */
export async function pointAtHighlight(
  page: Page,
  text: string,
  action: 'move' | 'click' = 'move',
): Promise<void> {
  const point = await page.evaluate((text) => {
    const range = Array.from(CSS.highlights.values())
      .flatMap((highlight) => Array.from(highlight))
      .find((candidate) => candidate instanceof Range && candidate.toString() === text);
    const rect = range instanceof Range ? range.getBoundingClientRect() : undefined;
    return rect && { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }, text);
  if (!point) throw new Error(`"${text}" is not underlined`);
  await page.mouse[action](point.x, point.y);
}

/** Stores settings the way the popup does. Open pages pick them up right away. */
export async function setAutoFix(
  context: BrowserContext,
  autoFix: Partial<Settings['autoFix']>,
): Promise<void> {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const settings: Settings = { autoFix: { ...DEFAULT_SETTINGS.autoFix, ...autoFix } };
  await worker.evaluate((settings) => chrome.storage.local.set({ settings }), settings);
}
