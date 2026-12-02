import { defineContentScript } from 'wxt/utils/define-content-script';

import { FieldSession } from '../content/field-session';
import { RemoteChecker } from '../engine/client';
import type { Checker } from '../engine/types';
import { findField, isCheckable, isEditableTextField } from '../fields/eligibility';
import { PlainField } from '../fields/plain-field';
import { RichField } from '../fields/rich-field';
import { DEFAULT_SETTINGS, type Settings } from '../settings/settings';
import { loadSettings, watchSettings } from '../settings/storage';
import { HighlightUnderlines } from '../ui/highlight-underlines';
import { MirrorUnderlines } from '../ui/mirror-underlines';

/** How often to notice that the active field was removed or became read-only. */
const CLEANUP_INTERVAL = 1000;

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  allFrames: true,
  matchAboutBlank: true,
  runAt: 'document_idle',
  main(ctx) {
    const checker = new RemoteChecker();
    const ignored = new Set<string>();
    // Nothing is fixed automatically until the settings say so.
    let settings: Settings = DEFAULT_SETTINGS;
    const getSettings = () => settings;
    void loadSettings().then((loaded) => {
      settings = loaded;
    });
    watchSettings((changed) => {
      settings = changed;
    }, ctx.signal);
    // Only the most recently used field is checked. Its underlines stay when it loses focus.
    let session: FieldSession | undefined;

    const endSession = () => {
      const ended = session;
      session = undefined;
      ended?.destroy();
    };

    const activate = (target: unknown) => {
      const element = findField(target);
      if (!element) return;
      if (session?.field.element === element && session.field.isValid) return;
      if (!isCheckable(element)) return;
      endSession();
      session = createSession(element, checker, ignored, getSettings);
    };

    const onFieldEvent = (event: Event) => {
      // Unlike event.target, the composed path reveals fields inside open shadow roots.
      activate(event.composedPath()[0]);
    };
    ctx.addEventListener(window, 'focusin', onFieldEvent, { capture: true });
    // Focus moving within one shadow root does not reach the window, but typing does.
    ctx.addEventListener(window, 'input', onFieldEvent, { capture: true });

    ctx.setInterval(() => {
      if (session && !session.field.isValid) endSession();
    }, CLEANUP_INTERVAL);
    // Runs when the extension is updated, reloaded, or removed while the page stays open.
    ctx.onInvalidated(endSession);

    activate(deepActiveElement());
  },
});

function createSession(
  element: HTMLElement,
  checker: Checker,
  ignored: Set<string>,
  settings: () => Settings,
): FieldSession {
  if (isEditableTextField(element)) {
    return new FieldSession(
      new PlainField(element),
      (overlay) => new MirrorUnderlines(element, overlay),
      checker,
      ignored,
      settings,
    );
  }
  const field = new RichField(element);
  return new FieldSession(
    field,
    (overlay) => new HighlightUnderlines(field, overlay),
    checker,
    ignored,
    settings,
  );
}

function deepActiveElement(): Element | null {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return element;
}
