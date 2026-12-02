import { isMasked } from './eligibility';
import { MAX_LENGTH } from './field';

/** Stands in for things that are not text, such as images, so the words around them stay apart. */
const OBJECT = '\uFFFC';
/** Separates blocks. A blank line makes the checker treat them as unrelated paragraphs. */
const BLOCK_BREAK = '\n\n';

/** Elements that show something other than their text. */
const OBJECTS =
  'img, svg, math, video, audio, canvas, iframe, object, embed, input, textarea, select, button';

/** Text that is not the user's own prose: code, quoted email replies, and opted-out parts. */
const NOT_PROSE =
  'pre, code, kbd, samp, blockquote[type="cite"], .gmail_quote, [spellcheck="false"]';

/** Invisible characters: soft hyphens, and what editors insert to hold the cursor. */
const INVISIBLE = new Set(['\u00AD', '\u200B', '\u2060', '\uFEFF']);
const COLLAPSIBLE = new Set([' ', '\t', '\n', '\r', '\f']);
/** Elements narrower than this are markers, such as another person's cursor. */
const MIN_OBJECT_WIDTH = 4;
const NO_BREAK_SPACE = '\u00A0';

/** Consecutive characters of the text that are also consecutive in one DOM text node. */
interface Run {
  /** Offset in the text. */
  start: number;
  length: number;
  node: Text;
  /** Offset in the node. */
  offset: number;
  /** Whether something that is not in the text sits before this, which an edit would delete. */
  followsHidden: boolean;
}

/** A position in the DOM. */
export interface Point {
  node: Node;
  offset: number;
}

/**
 * The text of a rich text editor as the user sees it, with a map back to the DOM.
 *
 * Some text has no place in the map. It gives the checker context, but cannot be edited: breaks
 * between blocks, stand-ins for images, and text that is not editable or not prose.
 */
export class RichText {
  constructor(
    readonly text: string,
    private readonly runs: readonly Run[],
  ) {}

  /** The DOM range for part of the text, or null if any of it is not in the map. */
  range(start: number, end: number): Range | null {
    if (start === end) {
      const point = this.pointAt(start);
      if (!point) return null;
      const range = document.createRange();
      range.setStart(point.node, point.offset);
      return range;
    }

    const first = this.runIndexAt(start);
    const last = this.runIndexAt(end - 1);
    const firstRun = this.runs[first];
    const lastRun = this.runs[last];
    if (!firstRun || !lastRun) return null;
    for (let index = first; index < last; index++) {
      const run = this.runs[index];
      const next = this.runs[index + 1];
      if (!run || run.start + run.length !== next?.start || next.followsHidden) return null;
    }

    const range = document.createRange();
    range.setStart(firstRun.node, firstRun.offset + start - firstRun.start);
    range.setEnd(lastRun.node, lastRun.offset + end - lastRun.start);
    return range;
  }

  /** The DOM position for an offset, preferring the end of the previous character. */
  pointAt(offset: number): Point | null {
    const before = this.runs[this.runIndexAt(offset - 1)];
    if (before) return { node: before.node, offset: before.offset + offset - before.start };
    const after = this.runs[this.runIndexAt(offset)];
    return after ? { node: after.node, offset: after.offset + offset - after.start } : null;
  }

  /** The offset for a DOM position, or null if it is not next to mapped text. */
  offsetOf(node: Node | null, offset: number): number | null {
    if (node instanceof Element) {
      const before = deepestText(node.childNodes[offset - 1], 'lastChild');
      if (before) return this.offsetOf(before, before.length);
      const after = offset === 0 ? deepestText(node.firstChild, 'firstChild') : null;
      return after ? this.offsetOf(after, 0) : null;
    }

    const runs = this.runs.filter((run) => run.node === node);
    const run = runs.findLast((candidate) => candidate.offset <= offset) ?? runs[0];
    if (!run) return null;
    return run.start + Math.max(0, Math.min(offset - run.offset, run.length));
  }

  /** The index of the run that contains the character at an offset, or -1. */
  private runIndexAt(offset: number): number {
    let low = 0;
    let high = this.runs.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const run = this.runs[middle];
      if (!run) break;
      if (offset < run.start) high = middle - 1;
      else if (offset >= run.start + run.length) low = middle + 1;
      else return middle;
    }
    return -1;
  }
}

function deepestText(
  node: Node | null | undefined,
  direction: 'firstChild' | 'lastChild',
): Text | null {
  let current = node;
  while (current?.[direction]) current = current[direction];
  return current instanceof Text ? current : null;
}

/** Reads the content of an editor, or returns null if it is too long. */
export function readRichText(editor: HTMLElement): RichText | null {
  const reader = new Reader();
  reader.readChildren(editor, getComputedStyle(editor), true);
  if (reader.isFull) return null;
  return new RichText(reader.text, reader.runs);
}

class Reader {
  text = '';
  readonly runs: Run[] = [];
  private breakPending = false;
  private skippedHidden = false;
  /** Whether a collapsible space would disappear here, as it does after a space or line break. */
  private swallowSpace = true;

  /** Whether there is more text than can be checked. Reading stops there. */
  get isFull(): boolean {
    return this.text.length > MAX_LENGTH;
  }

  /** @param editable Whether the text belongs in the map. */
  readChildren(parent: Element, style: CSSStyleDeclaration, editable: boolean): void {
    for (const child of parent.childNodes) {
      if (this.isFull) return;
      if (child instanceof Text) {
        this.readText(child, style.getPropertyValue('white-space-collapse'), editable);
      } else if (child instanceof Element) {
        this.readElement(child, editable);
      }
    }
  }

  private readElement(element: Element, editable: boolean): void {
    if (element.localName === 'br') {
      this.append('\n');
      this.swallowSpace = true;
      return;
    }
    const style = getComputedStyle(element);
    if (style.display === 'none' || style.visibility !== 'visible') {
      this.skippedHidden = true;
      return;
    }

    const masked = isMasked(style);
    const isExcluded =
      masked ||
      element.matches(NOT_PROSE) ||
      (element instanceof HTMLElement && !element.isContentEditable);
    const isObject = element.matches(OBJECTS);
    const isFloatingLabel = isExcluded && /^(absolute|fixed)$/.test(style.position);
    // Editors add empty images and elements to hold a cursor. They do not separate words.
    const isMarker = () => element.getBoundingClientRect().width < MIN_OBJECT_WIDTH;
    if (isFloatingLabel || (isObject && element.getAttribute('alt') === '' && isMarker())) {
      this.skippedHidden = true;
      return;
    }

    const isBlock = !/^(inline|contents|ruby)/.test(style.display);
    if (isBlock) this.breakBlock();
    if (isObject) {
      this.appendObject();
    } else if (!isExcluded) {
      this.readChildren(element, style, editable);
    } else if (masked && !isBlock) {
      this.appendObject();
    } else if (!isBlock) {
      // Mentions and inline code are part of a sentence, so keep them as context.
      const { length } = this.text;
      this.readChildren(element, style, false);
      if (this.text.length === length) {
        if (isMarker()) this.skippedHidden = true;
        else this.appendObject();
      }
    }
    if (isBlock) this.breakBlock();
  }

  private appendObject(): void {
    this.append(OBJECT);
    this.swallowSpace = false;
  }

  private readText(node: Text, collapse: string, editable: boolean): void {
    const collapsesSpaces = collapse === 'collapse' || collapse === 'preserve-breaks';
    for (let offset = 0; offset < node.data.length && !this.isFull; offset++) {
      const character = node.data.charAt(offset);
      if (INVISIBLE.has(character)) continue;

      let output = character === NO_BREAK_SPACE ? ' ' : character;
      const isKeptBreak = collapse === 'preserve-breaks' && character === '\n';
      if (collapsesSpaces && COLLAPSIBLE.has(character)) {
        if (this.swallowSpace && !isKeptBreak) continue;
        output = isKeptBreak ? '\n' : ' ';
        this.swallowSpace = true;
      } else {
        this.swallowSpace = false;
      }

      this.append(output);
      if (editable) this.map(node, offset);
    }
  }

  private breakBlock(): void {
    this.breakPending = this.text !== '';
    this.swallowSpace = true;
  }

  private append(text: string): void {
    if (this.breakPending) this.text += BLOCK_BREAK;
    this.breakPending = false;
    this.text += text;
  }

  /** Maps the last character of the text to a position in a node. */
  private map(node: Text, offset: number): void {
    const start = this.text.length - 1;
    const run = this.runs.at(-1);
    const continues =
      run?.node === node && run.offset + run.length === offset && run.start + run.length === start;
    if (continues) run.length++;
    else this.runs.push({ start, length: 1, node, offset, followsHidden: this.skippedHidden });
    this.skippedHidden = false;
  }
}
