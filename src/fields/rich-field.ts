import { type Edit, applyToText, mapOffset, replaceSelection, trimEdit } from './edit';
import { isEditableRichText } from './eligibility';
import type { Field } from './field';
import { type Point, type RichText, readRichText } from './rich-text';

/** User input that means the cursor is where the user wants it. */
const USER_INPUT = ['keydown', 'pointerdown', 'beforeinput', 'compositionstart'];

/** How long an editor may take to show an edit before we assume that the page blocked it. */
const RENDER_TIMEOUT = 500;

/** A `contenteditable` element, from a simple note to a full editor such as Lexical or Slate. */
export class RichField implements Field {
  /** The content as last read, null if it is too long, or undefined if it must be read again. */
  private content: RichText | null | undefined;
  /** Returns whether there are changes that the observer has not reported yet. */
  private hasPendingChanges: () => boolean = () => true;

  constructor(readonly element: HTMLElement) {}

  get isValid(): boolean {
    return this.element.isConnected && isEditableRichText(this.element);
  }

  get caret(): number | null {
    const selection = this.selection();
    if (!selection || !this.element.contains(selection.focusNode)) return null;
    return this.read()?.offsetOf(selection.focusNode, selection.focusOffset) ?? null;
  }

  readText(): string | null {
    return this.read()?.text ?? null;
  }

  invalidate(): void {
    this.content = undefined;
  }

  observe(onChange: () => void, signal: AbortSignal): void {
    const handleChange = () => {
      // Reading a very long document after every change would slow down typing.
      if (signal.aborted || this.content === null) return;
      this.content = undefined;
      onChange();
    };
    const observer = new MutationObserver(handleChange);
    observer.observe(this.element, { childList: true, characterData: true, subtree: true });

    this.hasPendingChanges = () => {
      const isPending = observer.takeRecords().length > 0;
      // Taking the records cancels the observer's own callback, so schedule it again.
      if (isPending) queueMicrotask(handleChange);
      return isPending;
    };
    signal.addEventListener('abort', () => {
      observer.disconnect();
      this.hasPendingChanges = () => true;
    });
  }

  /** The DOM range for part of the current text, or null if it cannot be edited as a whole. */
  range(start: number, end: number): Range | null {
    return this.read()?.range(start, end) ?? null;
  }

  canApply(edit: Edit): boolean {
    return this.range(edit.start, edit.end) !== null;
  }

  async apply(edit: Edit, expected: string): Promise<void> {
    const restoreSelection = this.saveSelection(edit, expected);
    // Focusing can run page code that changes the field, so check everything afterwards.
    this.element.focus({ preventScroll: true });
    // Styles and attributes can also change what may be edited, and are not observed.
    this.invalidate();
    if (!this.isValid || !this.isFocused() || this.readText() !== expected) return;

    // Text that crosses formatting would take on the format of its first character, so change as
    // little of it as possible.
    const range = this.range(edit.start, edit.end);
    if (!range) return;
    const crossesNodes = range.startContainer !== range.endContainer;
    const change = crossesNodes ? trimEdit(edit, expected) : edit;
    const target = crossesNodes ? this.range(change.start, change.end) : range;
    if (!target) return;

    // Select, edit, and deselect without waiting. If the user could type while the text is
    // selected, they would replace it.
    this.select(
      { node: target.startContainer, offset: target.startOffset },
      { node: target.endContainer, offset: target.endOffset },
    );
    const isEditedByBrowser = replaceSelection(this.element, change.text, [
      new StaticRange(target),
    ]);
    if (!isEditedByBrowser || !restoreSelection()) this.clearSelection();

    // From here on, the user decides where the cursor is as soon as they do anything.
    const input = new AbortController();
    const onInput = () => {
      input.abort();
    };
    for (const type of USER_INPUT) {
      window.addEventListener(type, onInput, { capture: true, signal: input.signal });
    }
    // A function, because the user can interrupt during any of the waits below.
    const isInterrupted = () => input.signal.aborted;

    if (isEditedByBrowser) {
      // Editors can still move the cursor to the edit after they notice it.
      for (const wait of [nextTimer, nextFrame]) {
        await wait();
        if (isInterrupted()) return;
        restoreSelection();
      }
    } else {
      // An editor that handles the edit itself updates its document first and the page later.
      // Until then its cursor is at the edit, so ours must be too. Otherwise the next key could
      // end up in one place on the page and in another in the document.
      const result = applyToText(edit, expected);
      const deadline = performance.now() + RENDER_TIMEOUT;
      // Many editors show the edit at once or in the same task. Then the cursor can go back before
      // the user has any chance to type.
      await nextMicrotasks();
      if (isInterrupted()) return;
      if (this.readText() === result) {
        restoreSelection();
      } else {
        while (this.readText() !== result && performance.now() < deadline) {
          await nextFrame();
          if (isInterrupted()) return;
        }
        // Slate ignores selection changes until a timer that it sets while rendering.
        await nextTimer();
        if (isInterrupted()) return;
        restoreSelection();
      }
      await nextFrame();
      if (isInterrupted()) return;
      restoreSelection();
    }
    input.abort();
  }

  private read(): RichText | null {
    // A document that is too long is only read again once it is invalidated.
    if (this.content === null) return null;
    if (this.hasPendingChanges() || !this.content) this.content = readRichText(this.element);
    return this.content;
  }

  private isFocused(): boolean {
    const root = this.element.getRootNode() as Document | ShadowRoot;
    // In design mode, the body has focus without being the active element in every case.
    return this.element.contains(root.activeElement) || this.element === document.body;
  }

  /**
   * Remembers the selection, and returns a function that restores it if possible.
   *
   * That works whether or not the edit of `before` has been applied, because pages can block it
   * and editors can apply it later.
   */
  private saveSelection(edit: Edit, before: string): () => boolean {
    const after = applyToText(edit, before);
    const selection = this.selection();
    const isInside = selection !== null && this.element.contains(selection.anchorNode);
    const anchor = isInside
      ? this.trackPoint(selection.anchorNode, selection.anchorOffset, edit)
      : null;
    const focus = isInside
      ? this.trackPoint(selection.focusNode, selection.focusOffset, edit)
      : null;

    return () => {
      if (!this.isValid || !this.isFocused()) return false;
      const text = this.readText();
      if (text !== before && text !== after) return false;
      const from = anchor?.(text === after);
      const to = focus?.(text === after);
      if (!from || !to) return false;
      this.select(from, to);
      return true;
    };
  }

  /** Leaves a cursor instead of a selection, which the next key would replace. */
  private clearSelection(): void {
    const selection = this.selection();
    if (selection?.rangeCount && this.element.contains(selection.focusNode)) {
      selection.collapseToEnd();
    }
  }

  /** Returns a function that finds the point again, given whether the edit has been applied. */
  private trackPoint(
    node: Node | null,
    offset: number,
    edit: Edit,
  ): (isApplied: boolean) => Point | null {
    const textOffset = this.read()?.offsetOf(node, offset) ?? null;
    if (textOffset !== null) {
      return (isApplied) =>
        this.read()?.pointAt(isApplied ? mapOffset(textOffset, edit) : textOffset) ?? null;
    }

    // There is no text here, for example on an empty line. The browser keeps ranges up to date.
    const range = document.createRange();
    if (node) range.setStart(node, offset);
    return () =>
      this.element.contains(range.startContainer)
        ? { node: range.startContainer, offset: range.startOffset }
        : null;
  }

  private select(from: Point, to: Point): void {
    const selection = this.selection();
    const isSelected =
      selection?.anchorNode === from.node &&
      selection.anchorOffset === from.offset &&
      selection.focusNode === to.node &&
      selection.focusOffset === to.offset;
    if (!isSelected) selection?.setBaseAndExtent(from.node, from.offset, to.node, to.offset);
  }

  private selection(): Selection | null {
    // Chrome hides selections inside a shadow root from the document, and has this instead.
    const root: Node & { getSelection?: () => Selection | null } = this.element.getRootNode();
    return root.getSelection?.() ?? document.getSelection();
  }
}

/** Waits for updates that scripts have already queued, such as an editor rendering an edit. */
async function nextMicrotasks(): Promise<void> {
  // Updates can queue further updates, such as a state change that then renders.
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

/** Waits for timers that are already set. Slate ignores selection changes until one of those. */
function nextTimer(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

/** Waits until scripts have handled the next frame. */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve));
  });
}
