import { defineContentScript } from 'wxt/utils/define-content-script';

import { FieldSession } from '../content/field-session';
import { RemoteChecker } from '../engine/client';
import { isCheckableField } from '../fields/eligibility';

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
    // Only the most recently used field is checked. Its underlines stay when it loses focus.
    let session: FieldSession | undefined;

    const endSession = () => {
      session?.destroy();
      session = undefined;
    };

    const activate = (target: unknown) => {
      if (session?.field === target && session?.isValid) return;
      if (!isCheckableField(target)) return;
      endSession();
      session = new FieldSession(target, checker, ignored);
    };

    const onFieldEvent = (event: Event) => {
      // Unlike event.target, the composed path reveals fields inside open shadow roots.
      activate(event.composedPath()[0]);
    };
    ctx.addEventListener(window, 'focusin', onFieldEvent, { capture: true });
    // Focus moving within one shadow root does not reach the window, but typing does.
    ctx.addEventListener(window, 'input', onFieldEvent, { capture: true });

    ctx.setInterval(() => {
      if (session && !session.isValid) endSession();
    }, CLEANUP_INTERVAL);
    // Runs when the extension is updated, reloaded, or removed while the page stays open.
    ctx.onInvalidated(endSession);

    activate(deepActiveElement());
  },
});

function deepActiveElement(): Element | null {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return element;
}
