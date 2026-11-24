/// <reference lib="webworker" />
/**
 * Dedicated worker that owns the Harper engine.
 *
 * Running the engine here keeps long checks from blocking the offscreen document's message handling.
 */
import { LocalLinter } from 'harper.js';
import { binary } from 'harper.js/binary';

import { HarperChecker } from './harper-checker';
import { type WorkerRequest, type WorkerResponse, errorMessage } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

const ready: Promise<HarperChecker> = (async () => {
  const linter = new LocalLinter({ binary });
  await linter.setup();
  return new HarperChecker(linter);
})();

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const { id, text } = event.data;
  void (async () => {
    let response: WorkerResponse;
    try {
      const checker = await ready;
      response = { id, ok: true, issues: await checker.check(text) };
    } catch (error) {
      response = { id, ok: false, error: errorMessage(error) };
    }
    self.postMessage(response);
  })();
});
