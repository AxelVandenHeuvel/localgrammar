import { browser } from 'wxt/browser';

import type { CheckRequest, CheckResponse } from '../../engine/protocol';

const status = document.querySelector<HTMLElement>('#engine-status');
const statusText = document.querySelector<HTMLElement>('#engine-status-text');

function setStatus(state: 'loading' | 'ready' | 'error', text: string): void {
  if (!status || !statusText) return;
  status.dataset.state = state;
  statusText.textContent = text;
}

async function probeEngine(): Promise<void> {
  const request: CheckRequest = { type: 'check', text: 'Engine check.' };
  const response = await browser.runtime.sendMessage<CheckRequest, CheckResponse>(request);
  if (response.ok) {
    setStatus('ready', 'Engine running locally');
  } else {
    setStatus('error', `Engine error: ${response.error}`);
  }
}

void probeEngine();
