import type { Fix, Issue, IssueCategory } from '../engine/types';
import { fixLabel } from './fix-label';

const MAX_FIXES = 3;
/** Space between the popover and the underlined text. */
const ANCHOR_GAP = 8;
const VIEWPORT_MARGIN = 8;

const CATEGORY_LABELS: Readonly<Record<IssueCategory, string>> = {
  spelling: 'Spelling',
  grammar: 'Grammar',
  style: 'Style',
};

export interface PopoverOptions {
  issue: Issue;
  /** The issue's text. */
  original: string;
  /** Fixes that can be applied, best first. */
  fixes: readonly Fix[];
  /** Where the issue is in the viewport. */
  anchor: DOMRect;
  onFix: (fix: Fix) => void;
  onIgnore: () => void;
}

/** A small card next to an underline that explains the issue and offers fixes. */
export class SuggestionPopover {
  readonly element = document.createElement('div');

  constructor() {
    this.element.className = 'popover';
    this.element.role = 'dialog';
    this.element.ariaLabel = 'Writing suggestion';
    this.element.hidden = true;
  }

  show({ issue, original, fixes, anchor, onFix, onIgnore }: PopoverOptions): void {
    this.element.dataset.category = issue.category;

    // The fixes come first, because applying one is what the popover is usually opened for.
    const fixButtons = create('div', 'fixes');
    for (const fix of fixes.slice(0, MAX_FIXES)) {
      fixButtons.append(
        createButton('fix', fixLabel(fix, original), () => {
          onFix(fix);
        }),
      );
    }

    const header = create('div', 'header');
    header.append(
      create('span', 'category', CATEGORY_LABELS[issue.category]),
      createButton('ignore', 'Ignore', onIgnore),
    );
    const message = create('p', 'message');
    message.append(...formatMessage(issue.message));

    const explanation = create('div', 'explanation');
    explanation.append(header, message);
    this.element.replaceChildren(...(fixes.length > 0 ? [fixButtons] : []), explanation);
    this.element.hidden = false;
    this.place(anchor);
  }

  hide(): void {
    this.element.hidden = true;
  }

  /** Places the popover below the text, or above it when there is not enough room. */
  private place(anchor: DOMRect): void {
    const { offsetWidth: width, offsetHeight: height } = this.element;
    const { clientWidth, clientHeight } = document.documentElement;
    // In quirks mode the root element's height is the page's, not the viewport's.
    const viewportHeight = document.compatMode === 'CSS1Compat' ? clientHeight : innerHeight;

    const below = anchor.bottom + ANCHOR_GAP;
    const above = anchor.top - ANCHOR_GAP - height;
    const fitsBelow = below + height <= viewportHeight - VIEWPORT_MARGIN;
    const top = fitsBelow || above < VIEWPORT_MARGIN ? below : above;
    const maxLeft = clientWidth - VIEWPORT_MARGIN - width;
    const left = Math.max(VIEWPORT_MARGIN, Math.min(anchor.left, maxLeft));

    this.element.style.left = `${String(Math.round(left))}px`;
    this.element.style.top = `${String(Math.round(top))}px`;
  }
}

function create(tag: string, className: string, text = ''): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function createButton(className: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}

/** Engine messages mark quoted words with backticks. */
function formatMessage(message: string): (string | HTMLElement)[] {
  return message
    .split('`')
    .map((part, index) => (index % 2 === 1 ? create('strong', '', part) : part));
}
