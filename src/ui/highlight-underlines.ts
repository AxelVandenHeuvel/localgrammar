import type { Span } from '../engine/rebase';
import type { Issue } from '../engine/types';
import type { RichField } from '../fields/rich-field';
import css from './highlight-underlines.css?inline';
import { type Overlay, deepElementFromPoint } from './overlay';
import { type Underlines, nearestHit, nearestLine } from './underlines';

const PREFIX = 'localgrammar-';

/**
 * Underlines for rich text, drawn by the browser with the CSS Custom Highlight API.
 *
 * The browser keeps them attached to the text as it moves, scrolls, or gets covered, and the
 * editor's content is never touched.
 */
export class HighlightUnderlines implements Underlines {
  readonly needsOverlay = false;

  private readonly sheet = new CSSStyleSheet();
  /** Where the style sheet is installed. A shadow root does not use the document's styles. */
  private root: DocumentOrShadowRoot | undefined;
  private ranges = new Map<Issue, Range>();
  private fixed: Range[] = [];
  private highlights = new Map<string, Highlight>();
  private active: Issue | undefined;

  constructor(
    private readonly field: RichField,
    private readonly overlay: Overlay,
  ) {
    this.sheet.replaceSync(css);
  }

  render(text: string, issues: readonly Issue[], fixed: readonly Span[]): void {
    this.ranges = new Map();
    this.fixed = [];
    if (this.field.readText() === text) {
      for (const issue of issues) {
        const range = this.field.range(issue.start, issue.end);
        if (range) this.ranges.set(issue, range);
      }
      for (const span of fixed) {
        const range = this.field.range(span.start, span.end);
        if (range) this.fixed.push(range);
      }
    }
    this.update();
  }

  clear(): void {
    this.ranges = new Map();
    this.fixed = [];
    this.active = undefined;
    this.update();
    this.uninstallStyles();
  }

  sync(): void {
    // The page shares these with us, so it can remove them, for example by replacing its styles.
    this.installStyles();
    for (const [name, highlight] of this.highlights) {
      if (CSS.highlights.get(name) !== highlight) CSS.highlights.set(name, highlight);
    }
  }

  setActive(issue: Issue | undefined): void {
    if (issue === this.active) return;
    this.active = issue;
    this.update();
  }

  issueAt(x: number, y: number): Issue | undefined {
    const boxes = Array.from(this.ranges, ([issue, range]) =>
      visibleRects(range).map((rect) => [issue, rect] as const),
    ).flat();
    return nearestHit(boxes, x, y);
  }

  anchorFor(issue: Issue, y?: number): DOMRect | undefined {
    const range = this.ranges.get(issue);
    if (!range) return undefined;
    const rects = visibleRects(range).filter((rect) => this.isVisible(rect));
    if (y === undefined) return rects[0];
    return nearestLine(rects, y);
  }

  private isVisible(rect: DOMRect): boolean {
    const topmost = deepElementFromPoint(
      (rect.left + rect.right) / 2,
      (rect.top + rect.bottom) / 2,
    );
    return topmost === this.overlay.element || this.field.element.contains(topmost);
  }

  private update(): void {
    const groups = new Map<string, Range[]>();
    const add = (name: string, range: Range) => {
      groups.set(name, [...(groups.get(name) ?? []), range]);
    };
    for (const range of this.fixed) add(`${PREFIX}fixed`, range);
    for (const [issue, range] of this.ranges) {
      add(PREFIX + issue.category, range);
      if (issue === this.active) add(`${PREFIX}active-${issue.category}`, range);
    }

    for (const name of this.highlights.keys()) CSS.highlights.delete(name);
    this.highlights = new Map();
    for (const [name, ranges] of groups) this.highlights.set(name, new Highlight(...ranges));
    if (this.highlights.size > 0) this.sync();
  }

  private installStyles(): void {
    const root = this.field.element.getRootNode();
    // A removed editor has no document or shadow root to add styles to.
    if (!(root instanceof Document || root instanceof ShadowRoot)) return;
    if (this.root !== root) this.uninstallStyles();
    this.root = root;
    if (!root.adoptedStyleSheets.includes(this.sheet)) root.adoptedStyleSheets.push(this.sheet);
  }

  private uninstallStyles(): void {
    if (!this.root) return;
    const index = this.root.adoptedStyleSheets.indexOf(this.sheet);
    if (index !== -1) this.root.adoptedStyleSheets.splice(index, 1);
    this.root = undefined;
  }
}

function visibleRects(range: Range): DOMRect[] {
  return Array.from(range.getClientRects()).filter((rect) => rect.width > 0);
}
