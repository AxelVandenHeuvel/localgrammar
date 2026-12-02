import {
  type Edit,
  type EditingCommand,
  applyToText,
  mapOffset,
  replaceSelection,
  runEditingCommand,
  trimEdit,
} from './edit';
import { isEditableRichText } from './eligibility';
import type { Field } from './field';
import { type Point, type RichText, readRichText } from './rich-text';

/** User input that means the cursor is where the user wants it. */
const USER_INPUT = ['keydown', 'pointerdown', 'beforeinput', 'compositionstart'];

/** How long an editor may take to show an edit before we assume that the page blocked it. */
const RENDER_TIMEOUT = 500;
/** How long an editor may keep changing the page or the cursor after it shows an edit. */
const SETTLE_TIMEOUT = 300;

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

  get hasFocus(): boolean {
    const root = this.element.getRootNode() as Document | ShadowRoot;
    // In design mode, the body has focus without being the active element in every case.
    return this.element.contains(root.activeElement) || this.element === document.body;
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

  async apply(edit: Edit, expected: string): Promise<boolean> {
    const restoreSelection = this.saveSelection(edit, expected);
    // Focusing can run page code that changes the field, so check everything afterwards.
    this.element.focus({ preventScroll: true });
    // Styles and attributes can also change what may be edited, and are not observed.
    this.invalidate();
    if (!this.isValid || !this.hasFocus || this.readText() !== expected) return false;

    // Text that crosses formatting would take on the format of its first character, so change as
    // little of it as possible.
    const range = this.range(edit.start, edit.end);
    if (!range) return false;
    const crossesNodes = range.startContainer !== range.endContainer;
    const change = crossesNodes ? trimEdit(edit, expected) : edit;
    const target = crossesNodes ? this.range(change.start, change.end) : range;
    if (!target) return false;

    // Select, edit, and deselect without waiting. If the user could type while the text is
    // selected, they would replace it.
    this.select(
      { node: target.startContainer, offset: target.startOffset },
      { node: target.endContainer, offset: target.endOffset },
    );
    const isEditedByBrowser = replaceSelection(this.element, change.text, [
      new StaticRange(target),
    ]);
    // Editors can also let the browser edit, and then undo it to show the edit their own way.
    const result = applyToText(edit, expected);
    const isShown = isEditedByBrowser && this.readText() === result;
    if (!isShown || !restoreSelection()) this.clearSelection();
    return this.settle(result, restoreSelection);
  }

  /**
   * Keeps the cursor where the user left it while the page finishes handling an edit.
   *
   * Editors update their own document and the page at different times, and can move the cursor to
   * the edit when they do. Until the page shows the edit, the editor's cursor is at the edit, so
   * ours must be too. Until the editor has caught up with the page, it may also not know where the
   * cursor is. Either way, a key pressed meanwhile would end up in one place on the page and in
   * another in the document, or at the edit instead of at the cursor. So keys that type are held
   * back until the page has settled, and then typed where the user meant them to go.
   *
   * @returns Whether the page showed the edit.
   */
  private async settle(result: string, restoreSelection: () => boolean): Promise<boolean> {
    const held: HeldKey[] = [];
    const input = new AbortController();
    const onInput = (event: Event) => {
      const key = event instanceof KeyboardEvent ? toHeldKey(event) : null;
      if (!key) {
        // The user decides where the cursor is as soon as they do anything else.
        input.abort();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      held.push(key);
    };
    for (const type of USER_INPUT) {
      window.addEventListener(type, onInput, { capture: true, signal: input.signal });
    }
    // A function, because the user can interrupt during any of the waits below.
    const isInterrupted = () => input.signal.aborted;

    let isApplied = this.readText() === result;
    try {
      const deadline = performance.now() + RENDER_TIMEOUT;
      // Many editors show the edit at once or in the same task. Then the cursor can go back before
      // the user has any chance to type.
      await nextMicrotasks();
      if (isInterrupted()) return isApplied;
      isApplied = this.readText() === result;
      while (!isApplied && performance.now() < deadline) {
        await nextFrame();
        if (isInterrupted()) return isApplied;
        isApplied = this.readText() === result;
      }
      restoreSelection();

      // The page has settled once a whole frame passes in which it neither changes the content nor
      // moves the cursor.
      const settleDeadline = performance.now() + SETTLE_TIMEOUT;
      while (performance.now() < settleDeadline) {
        // Slate ignores selection changes until a timer that it sets while rendering.
        await nextTimer();
        if (isInterrupted()) return isApplied;
        restoreSelection();
        this.hasPendingChanges();
        const hasSelectionMoved = this.watchSelection();
        await nextFrame();
        if (isInterrupted()) return isApplied;
        if (!this.hasPendingChanges() && !hasSelectionMoved()) break;
      }
      restoreSelection();
      return isApplied;
    } finally {
      input.abort();
      if (held.length > 0 && this.isValid && this.hasFocus) this.type(held);
    }
  }

  /** Types keys that were held back, at the cursor. */
  private type(keys: readonly HeldKey[]): void {
    let text = '';
    const run = (command: EditingCommand) => {
      const selection = this.selection();
      const ranges = selection?.rangeCount ? [new StaticRange(selection.getRangeAt(0))] : [];
      runEditingCommand(this.element, command, ranges);
    };
    const flushText = () => {
      if (text !== '') run({ inputType: 'insertText', text });
      text = '';
    };
    for (const key of keys) {
      if (key.inputType === 'insertText') {
        text += key.text;
      } else {
        flushText();
        run(key);
      }
    }
    flushText();
  }

  private read(): RichText | null {
    // A document that is too long is only read again once it is invalidated.
    if (this.content === null) return null;
    if (this.hasPendingChanges() || !this.content) this.content = readRichText(this.element);
    return this.content;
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
      if (!this.isValid || !this.hasFocus) return false;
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

  /** Returns a function that tells whether the selection has moved since now. */
  private watchSelection(): () => boolean {
    const selection = this.selection();
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection ?? {};
    return () =>
      selection?.anchorNode !== anchorNode ||
      selection?.anchorOffset !== anchorOffset ||
      selection?.focusNode !== focusNode ||
      selection?.focusOffset !== focusOffset;
  }

  private selection(): Selection | null {
    // Chrome hides selections inside a shadow root from the document, and has this instead.
    const root: Node & { getSelection?: () => Selection | null } = this.element.getRootNode();
    return root.getSelection?.() ?? document.getSelection();
  }
}

/** A key that only types or deletes, which can be typed again later. */
type HeldKey = EditingCommand;

/** What a key does, if it only types or deletes, so it can be held back and typed later. */
function toHeldKey(event: KeyboardEvent): HeldKey | null {
  if (event.type !== 'keydown' || event.isComposing) return null;
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.key === 'Backspace') return { inputType: 'deleteContentBackward' };
  if (event.key === 'Enter') {
    return { inputType: event.shiftKey ? 'insertLineBreak' : 'insertParagraph' };
  }
  // Keys that type have their character as their name, while others, such as `Tab`, have a word.
  return Array.from(event.key).length === 1 ? { inputType: 'insertText', text: event.key } : null;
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
