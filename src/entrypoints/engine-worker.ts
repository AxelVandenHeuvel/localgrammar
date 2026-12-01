/// <reference lib="webworker" />
/**
 * Dedicated worker that owns the Harper engine, spawned by the offscreen document.
 *
 * It is built as its own file inside the extension, in development and production alike,
 * because Chrome only runs workers whose script comes from the extension's own origin.
 */
import { LocalLinter, createBinaryModuleFromUrl } from 'harper.js';
import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';

import { HarperChecker } from '../engine/harper-checker';
import { type WorkerRequest, type WorkerResponse, errorMessage } from '../engine/protocol';
import { HARPER_WASM_PATH } from '../engine/paths';

declare const self: DedicatedWorkerGlobalScope;

export default defineUnlistedScript(() => {
  const ready: Promise<HarperChecker> = (async () => {
    const binary = createBinaryModuleFromUrl(new URL(HARPER_WASM_PATH, self.location.origin).href);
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
});
