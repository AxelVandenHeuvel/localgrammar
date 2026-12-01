/**
 * Offscreen engine host.
 *
 * Service workers cannot spawn workers and are stopped when idle, so the engine lives here instead:
 * this document is created once and keeps a single engine worker alive for all tabs.
 */
import { browser } from 'wxt/browser';

import {
  type CheckResponse,
  type WorkerRequest,
  type WorkerResponse,
  isOffscreenCheckRequest,
} from '../../engine/protocol';
import { ENGINE_WORKER_PATH } from '../../engine/paths';

const worker = new Worker(browser.runtime.getURL(ENGINE_WORKER_PATH));
const pending = new Map<number, (response: CheckResponse) => void>();
let nextId = 0;

worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
  const { id, ...response } = event.data;
  pending.get(id)?.(response);
  pending.delete(id);
});

worker.addEventListener('error', (event) => {
  const error = event.message || 'The engine worker failed to start.';
  for (const resolve of pending.values()) resolve({ ok: false, error });
  pending.clear();
});

function check(text: string): Promise<CheckResponse> {
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    const request: WorkerRequest = { id, text };
    worker.postMessage(request);
  });
}

browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isOffscreenCheckRequest(message)) return false;
  void check(message.text).then(sendResponse);
  return true;
});
