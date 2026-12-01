import { browser } from 'wxt/browser';

import type { CheckRequest, CheckResponse } from './protocol';
import type { Checker, Issue } from './types';

/** A {@link Checker} that asks the shared engine host, for use in content scripts and pages. */
export class RemoteChecker implements Checker {
  async check(text: string): Promise<Issue[]> {
    const response = await browser.runtime.sendMessage<CheckRequest, CheckResponse>({
      type: 'check',
      text,
    });
    if (!response.ok) throw new Error(response.error);
    return response.issues;
  }
}
