import type { TextField } from '../fields/eligibility';

/** A rectangle in the field's own, unscaled CSS pixels, relative to its scrolled content. */
export interface TextRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Every style that affects where text lands inside a field. */
const TEXT_STYLES = [
  'direction',
  'font-family',
  'font-feature-settings',
  'font-kerning',
  'font-optical-sizing',
  'font-size',
  'font-size-adjust',
  'font-stretch',
  'font-style',
  'font-variant-alternates',
  'font-variant-caps',
  'font-variant-east-asian',
  'font-variant-ligatures',
  'font-variant-numeric',
  'font-variant-position',
  'font-variation-settings',
  'font-weight',
  'hyphens',
  'letter-spacing',
  'line-break',
  'line-height',
  'overflow-wrap',
  'padding-bottom',
  'padding-left',
  'padding-right',
  'padding-top',
  'tab-size',
  'text-align',
  'text-indent',
  'text-rendering',
  'text-transform',
  'text-wrap-style',
  'unicode-bidi',
  'white-space-collapse',
  'text-wrap-mode',
  'word-break',
  'word-spacing',
];

/**
 * An invisible copy of a field's text with an identical layout.
 *
 * Browsers do not expose where text sits inside a `textarea` or `input`, so we lay out the same text
 * in a normal element and measure that instead.
 */
export class TextMirror {
  readonly element = document.createElement('div');
  private readonly content = document.createElement('div');
  private readonly text = document.createTextNode('');
  private signature = '';

  constructor(private readonly field: TextField) {
    this.element.className = 'mirror';
    this.element.ariaHidden = 'true';
    this.element.dataset.kind = field.localName;
    this.content.append(this.text);
    this.element.append(this.content);
  }

  /** Copies the field's layout. Returns whether anything changed, making old measurements stale. */
  syncLayout(): boolean {
    const style = getComputedStyle(this.field);
    const declarations = TEXT_STYLES.map((name): [string, string] => [
      name,
      style.getPropertyValue(name),
    ]);
    const { width, height } = paddingBox(this.field);
    declarations.push(['width', `${String(width)}px`]);
    if (this.field instanceof HTMLInputElement) {
      declarations.push(['height', `${String(height)}px`]);
    }

    const signature = JSON.stringify(declarations);
    if (signature === this.signature) return false;
    this.signature = signature;
    for (const [name, value] of declarations) this.element.style.setProperty(name, value);
    return true;
  }

  setText(text: string): void {
    if (this.text.data !== text) this.text.data = text;
  }

  /** Measures a range of the text. A range that wraps has one rectangle per line. */
  measure(start: number, end: number): TextRect[] {
    const origin = this.element.getBoundingClientRect();
    const range = document.createRange();
    range.setStart(this.text, start);
    range.setEnd(this.text, end);
    return Array.from(range.getClientRects())
      .filter((rect) => rect.width > 0)
      .map((rect) => ({
        left: rect.left - origin.left,
        top: rect.top - origin.top,
        width: rect.width,
        height: rect.height,
      }));
  }
}

/** The area inside a field's borders and scrollbar, in unscaled pixels from its border edge. */
export function paddingBox(field: TextField): TextRect {
  const style = getComputedStyle(field);
  const px = (name: string) => Number.parseFloat(style.getPropertyValue(name)) || 0;
  const isBorderBox = style.boxSizing === 'border-box';

  // Computed sizes keep the fraction of a pixel that clientWidth and clientHeight round off.
  const inner = (size: string, start: string, end: string) =>
    isBorderBox
      ? px(size) - px(`border-${start}-width`) - px(`border-${end}-width`)
      : px(size) + px(`padding-${start}`) + px(`padding-${end}`);
  const box: TextRect = {
    left: px('border-left-width'),
    top: px('border-top-width'),
    width: inner('width', 'left', 'right'),
    height: inner('height', 'top', 'bottom'),
  };
  // Chrome's client sizes describe an input's inner text box, without its padding. An input never
  // has scrollbars, so it does not need them.
  if (field instanceof HTMLInputElement) return box;

  // offsetWidth and clientWidth are both rounded, so a difference below 2px is not a scrollbar.
  const borders = px('border-left-width') + px('border-right-width');
  if (field.offsetWidth - borders - field.clientWidth >= 2) {
    // In right-to-left text the scrollbar is on the left, which clientLeft includes.
    box.left = field.clientLeft;
    box.width = field.clientWidth;
  }
  box.height = field.clientHeight;
  return box;
}
