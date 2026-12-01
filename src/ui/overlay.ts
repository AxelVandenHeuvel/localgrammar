import css from './overlay.css?inline';

export const OVERLAY_TAG = 'localgrammar-overlay';

/** Pointer events the page must not react to, for example by closing a menu on an outside click. */
const CONTAINED_EVENTS = [
  'pointerdown',
  'pointerup',
  'mousedown',
  'mouseup',
  'click',
  'dblclick',
  'auxclick',
  'contextmenu',
  'touchstart',
  'touchend',
];

/**
 * The single element localgrammar adds to a page, covering the viewport and ignoring the pointer.
 *
 * Its shadow root keeps page styles out and ours in. It is shown in the browser's top layer, so it
 * is never clipped or covered by the page, whatever `z-index`, `overflow`, or `transform` is used.
 */
export class Overlay {
  readonly element = document.createElement(OVERLAY_TAG);
  private readonly root: ShadowRoot;

  constructor() {
    this.element.popover = 'manual';
    this.root = this.element.attachShadow({ mode: 'open' });
    // Unlike a <style> element, a constructed style sheet is not subject to the page's CSP.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    this.root.adoptedStyleSheets = [sheet];

    for (const type of CONTAINED_EVENTS) {
      this.element.addEventListener(type, (event) => {
        event.stopPropagation();
      });
    }
    // Keeps focus, and therefore the cursor, in the field when our UI is clicked.
    this.element.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
  }

  append(...elements: Element[]): void {
    this.root.append(...elements);
  }

  /** Shows the overlay above everything else that is relevant to the field. */
  show(field: Element): void {
    // Everything outside an open modal dialog is inert, so the overlay must live inside it.
    const parent = closestModal(field) ?? document.documentElement;
    if (this.element.parentNode === parent && this.element.matches(':popover-open')) return;
    parent.append(this.element);
    this.element.showPopover();
  }

  hide(): void {
    this.element.remove();
  }
}

function closestModal(element: Element): Element | null {
  let current: Element | null = element;
  while (current) {
    const modal = current.closest('dialog:modal');
    if (modal) return modal;
    const root = current.getRootNode();
    current = root instanceof ShadowRoot ? root.host : null;
  }
  return null;
}

/** The topmost element at a point in the viewport, looking inside open shadow roots. */
export function deepElementFromPoint(x: number, y: number): Element | null {
  let element = document.elementFromPoint(x, y);
  while (element?.shadowRoot && element.localName !== OVERLAY_TAG) {
    const inner = element.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === element) break;
    element = inner;
  }
  return element;
}
