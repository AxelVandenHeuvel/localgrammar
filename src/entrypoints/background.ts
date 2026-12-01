import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

import {
  type CheckResponse,
  type OffscreenCheckRequest,
  errorMessage,
  isCheckRequest,
} from '../engine/protocol';

const OFFSCREEN_PATH = '/offscreen.html';

let ensuringOffscreen: Promise<void> | undefined;

/**
 * Makes sure the offscreen engine host exists and has finished loading.
 *
 * Concurrent callers share one attempt, covering both the lookup and the creation. Otherwise a
 * caller could find a document that is still loading and message it before it is listening.
 */
function ensureOffscreen(): Promise<void> {
  ensuringOffscreen ??= createOffscreenIfMissing().finally(() => {
    ensuringOffscreen = undefined;
  });
  return ensuringOffscreen;
}

async function createOffscreenIfMissing(): Promise<void> {
  const existing = await browser.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [browser.runtime.getURL(OFFSCREEN_PATH)],
  });
  if (existing.length > 0) return;

  await browser.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: ['WORKERS'],
    justification: 'Runs the local grammar engine in a worker so text never leaves the device.',
  });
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
