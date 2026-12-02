import { browser } from 'wxt/browser';

import type { CheckRequest, CheckResponse } from '../../engine/protocol';
import type { IssueCategory } from '../../engine/types';
import {
  AUTO_FIX_MODES,
  type AutoFixMode,
  CATEGORIES,
  type Settings,
} from '../../settings/settings';
import { loadSettings, saveSettings } from '../../settings/storage';

const CATEGORY_LABELS: Readonly<Record<IssueCategory, string>> = {
  spelling: 'Spelling',
  grammar: 'Grammar',
  style: 'Style',
};

const MODE_LABELS: Readonly<Record<AutoFixMode, string>> = {
  off: 'Off',
  certain: 'Certain',
  'best-guess': 'Best guess',
};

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

/** Shows one row per category, each with a choice of auto-fix mode. */
async function showAutoFixSettings(): Promise<void> {
  const container = document.querySelector<HTMLElement>('#auto-fix');
  if (!container) return;
  let settings: Settings = await loadSettings();

  container.replaceChildren(
    ...CATEGORIES.map((category) => {
      const row = document.createElement('div');
      row.className = 'setting';
      row.dataset.category = category;

      const label = document.createElement('span');
      label.className = 'setting-label';
      label.id = `auto-fix-${category}`;
      label.textContent = CATEGORY_LABELS[category];

      const choices = document.createElement('div');
      choices.className = 'segmented';
      choices.role = 'radiogroup';
      choices.setAttribute('aria-labelledby', label.id);
      for (const mode of AUTO_FIX_MODES) {
        const option = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = category;
        input.value = mode;
        input.checked = settings.autoFix[category] === mode;
        input.addEventListener('change', () => {
          settings = { ...settings, autoFix: { ...settings.autoFix, [category]: mode } };
          void saveSettings(settings);
        });
        const text = document.createElement('span');
        text.textContent = MODE_LABELS[mode];
        option.append(input, text);
        choices.append(option);
      }

      row.append(label, choices);
      return row;
    }),
  );
}

const undoHint = document.querySelector('#undo-hint');
if (undoHint && navigator.userAgent.includes('Mac OS X')) undoHint.textContent = '⌘Z';

void showAutoFixSettings();
void probeEngine();
