import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

import {
  type CheckResponse,
  type OffscreenCheckRequest,
  errorMessage,
  isCheckRequest,
} from '../engine/protocol';

const OFFSCREEN_PATH = '/offscreen.html';

let creatingOffscreen: Promise<void> | undefined;

/** Creates the offscreen engine host if it does not exist yet. Safe to call concurrently. */
async function ensureOffscreen(): Promise<void> {
  const url = browser.runtime.getURL(OFFSCREEN_PATH);
  const existing = await browser.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [url],
  });
  if (existing.length > 0) return;

  creatingOffscreen ??= browser.offscreen
    .createDocument({
      url: OFFSCREEN_PATH,
      reasons: ['WORKERS'],
      justification: 'Runs the local grammar engine in a worker so text never leaves the device.',
    })
    .finally(() => {
      creatingOffscreen = undefined;
    });
  await creatingOffscreen;
}

async function check(text: string): Promise<CheckResponse> {
  try {
    await ensureOffscreen();
    const request: OffscreenCheckRequest = { target: 'offscreen', type: 'check', text };
    return await browser.runtime.sendMessage<OffscreenCheckRequest, CheckResponse>(request);
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!isCheckRequest(message)) return false;
    void check(message.text).then(sendResponse);
    return true;
  });
});
