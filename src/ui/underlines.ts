import type { Issue } from '../engine/types';
import type { TextField } from '../fields/eligibility';
import { type Overlay, deepElementFromPoint } from './overlay';
import { TextMirror, type TextRect, paddingBox } from './text-mirror';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const WAVE_HEIGHT = 4;
const WAVE_STEP = 2;
/** Extra space below the text that still counts as pointing at the underline. */
const HIT_MARGIN = 3;

interface Mark {
  issue: Issue;
  rect: TextRect;
  element: HTMLElement;
}

/** How the field's scrolled content maps onto the viewport. */
interface Geometry {
  left: number;
  top: number;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  scrollLeft: number;
  scrollTop: number;
}

/** Draws wavy underlines over a text field and finds the issue at a point. */
export class Underlines {
  private readonly mirror: TextMirror;
  private readonly clip = document.createElement('div');
  private readonly content = document.createElement('div');
  private marks: Mark[] = [];
  private issues: readonly Issue[] = [];

  constructor(
    private readonly field: TextField,
    private readonly overlay: Overlay,
  ) {
    this.mirror = new TextMirror(field);
    this.clip.className = 'clip';
    this.clip.ariaHidden = 'true';
    this.content.className = 'marks';
    this.clip.append(this.content);
    overlay.append(this.mirror.element, this.clip);
  }

  /** Shows underlines for `issues`, whose offsets refer to `text`. */
  render(text: string, issues: readonly Issue[]): void {
    this.issues = issues;
    this.mirror.setText(text);
    this.mirror.syncLayout();
    this.draw();
    this.reposition();
  }

  /** Catches up with changes to the field's size, style, position, scrolling, and visibility. */
  sync(): void {
    if (this.mirror.syncLayout()) this.draw();
    this.reposition();
  }

  setActive(issue: Issue | undefined): void {
    for (const mark of this.marks)
      mark.element.toggleAttribute('data-active', mark.issue === issue);
  }

  /** The visible issue at a point in the viewport. */
  issueAt(x: number, y: number): Issue | undefined {
    const geometry = this.geometry();
    return this.marks.find(({ rect, element }) => {
      if (element.hidden) return false;
      const box = toViewport(rect, geometry);
      return (
        x >= box.left &&
        x <= box.right &&
        y >= box.top &&
        y <= box.bottom + HIT_MARGIN * geometry.scaleY
      );
    })?.issue;
  }

  /** Where an issue is on screen, preferring the line nearest to `y` if it wraps. */
  anchorFor(issue: Issue, y?: number): DOMRect | undefined {
    const geometry = this.geometry();
    const boxes = this.marks
      .filter((mark) => mark.issue === issue && !mark.element.hidden)
      .map((mark) => toViewport(mark.rect, geometry));
    if (y === undefined) return boxes[0];
    return boxes.find((box) => y <= box.bottom + HIT_MARGIN * geometry.scaleY) ?? boxes.at(-1);
  }

  private draw(): void {
    this.marks = this.issues.flatMap((issue) =>
      this.mirror
        .measure(issue.start, issue.end)
        .map((rect) => ({ issue, rect, element: createMark(issue, rect) })),
    );
    this.content.replaceChildren(...this.marks.map((mark) => mark.element));
  }

  private reposition(): void {
    const geometry = this.geometry();
    const { left, top, width, height, scaleX, scaleY, scrollLeft, scrollTop } = geometry;
    Object.assign(this.clip.style, {
      width: `${String(width)}px`,
      height: `${String(height)}px`,
      transform: `translate(${String(left)}px, ${String(top)}px) scale(${String(scaleX)}, ${String(scaleY)})`,
    });
    if (this.field instanceof HTMLInputElement) {
      // Inputs clip their text at the padding, while a textarea's text scrolls through it.
      const { paddingLeft, paddingRight } = getComputedStyle(this.field);
      this.clip.style.clipPath = `inset(0 ${paddingRight} 0 ${paddingLeft})`;
    }
    this.content.style.transform = `translate(${String(-scrollLeft)}px, ${String(-scrollTop)}px)`;

    // Read everything before writing, so that the browser computes layout only once.
    const visible = this.marks.map((mark) =>
      this.isVisible(toViewport(mark.rect, geometry), geometry),
    );
    this.marks.forEach((mark, index) => {
      mark.element.hidden = !visible[index];
    });
  }

  /** Whether the text is scrolled into view and not covered, for example by a menu or sticky header. */
  private isVisible(box: DOMRect, geometry: Geometry): boolean {
    const right = geometry.left + geometry.width * geometry.scaleX;
    const bottom = geometry.top + geometry.height * geometry.scaleY;
    const visibleLeft = Math.max(box.left, geometry.left);
    const visibleRight = Math.min(box.right, right);
    const y = (box.top + box.bottom) / 2;
    if (visibleLeft >= visibleRight || y < geometry.top || y > bottom) return false;

    const topmost = deepElementFromPoint((visibleLeft + visibleRight) / 2, y);
    return topmost === this.field || topmost === this.overlay.element;
  }

  private geometry(): Geometry {
    const { field } = this;
    const rect = field.getBoundingClientRect();
    const scaleX = rect.width / field.offsetWidth || 1;
    const scaleY = rect.height / field.offsetHeight || 1;
    const box = paddingBox(field);
    return {
      left: rect.left + box.left * scaleX,
      top: rect.top + box.top * scaleY,
      width: box.width,
      height: box.height,
      scaleX,
      scaleY,
      scrollLeft: field.scrollLeft,
      scrollTop: field.scrollTop,
    };
  }
}

function toViewport(rect: TextRect, geometry: Geometry): DOMRect {
  return new DOMRect(
    geometry.left + (rect.left - geometry.scrollLeft) * geometry.scaleX,
    geometry.top + (rect.top - geometry.scrollTop) * geometry.scaleY,
    rect.width * geometry.scaleX,
    rect.height * geometry.scaleY,
  );
}

function createMark(issue: Issue, rect: TextRect): HTMLElement {
  const mark = document.createElement('div');
  mark.className = 'mark';
  mark.dataset.category = issue.category;
  Object.assign(mark.style, {
    left: `${String(rect.left)}px`,
    top: `${String(rect.top)}px`,
    width: `${String(rect.width)}px`,
    height: `${String(rect.height)}px`,
  });

  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  svg.setAttribute('width', String(rect.width));
  svg.setAttribute('height', String(WAVE_HEIGHT));
  const path = document.createElementNS(SVG_NAMESPACE, 'path');
  const curves = Math.ceil(rect.width / WAVE_STEP);
  path.setAttribute(
    'd',
    `M0 2q1 -2 ${String(WAVE_STEP)} 0${`t${String(WAVE_STEP)} 0`.repeat(curves)}`,
  );
  svg.append(path);
  mark.append(svg);
  return mark;
}
