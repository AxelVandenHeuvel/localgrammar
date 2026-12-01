import { rebaseIssues } from '../engine/rebase';
import { ParagraphChecker } from '../engine/paragraph-checker';
import type { Checker, Issue } from '../engine/types';
import { applyEdit, fitsField, toEdit } from '../fields/edit';
import { type TextField, isEditableTextField } from '../fields/eligibility';
import { Overlay } from '../ui/overlay';
import { SuggestionPopover } from '../ui/popover';
import { Underlines } from '../ui/underlines';

/** How long to wait after a change before checking. */
const CHECK_DELAY = 150;
/** How long after the last keystroke the word at the cursor may be underlined. */
const TYPING_DELAY = 1000;
/** How often to look for changes that fire no event, such as the field moving or being cleared. */
const SYNC_INTERVAL = 200;
const HOVER_OPEN_DELAY = 150;
/** Long enough to move the pointer across the gap between the underline and the popover. */
const HOVER_CLOSE_DELAY = 250;
/** Longer texts are left to the browser's spellcheck, because measuring them slows down typing. */
const MAX_LENGTH = 30_000;

/** Checks one text field and shows its issues, from creation until {@link destroy}. */
export class FieldSession {
  private readonly checker: Checker;
  private readonly overlay = new Overlay();
  private readonly popover = new SuggestionPopover();
  private readonly underlines: Underlines;
  private readonly listeners = new AbortController();
  private readonly originalSpellcheck: string | null;
  private readonly syncTimer: ReturnType<typeof setInterval>;

  /** The text that `issues` refers to. */
  private text = '';
  private issues: Issue[] = [];
  private visibleIssues: Issue[] = [];

  private checking = false;
  private checkAgain = false;
  private checkTimer: ReturnType<typeof setTimeout> | undefined;

  private typing = false;
  private typingTimer: ReturnType<typeof setTimeout> | undefined;

  /** The issue whose popover is open. */
  private openIssue: Issue | undefined;
  /** The issue whose popover is about to open. */
  private hoveredIssue: Issue | undefined;
  private openTimer: ReturnType<typeof setTimeout> | undefined;
  private closeTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * @param ignored Keys of issues the user ignored, shared by every field on the page.
   */
  constructor(
    readonly field: TextField,
    checker: Checker,
    private readonly ignored: Set<string>,
  ) {
    this.checker = new ParagraphChecker(checker);
    this.underlines = new Underlines(field, this.overlay);
    this.overlay.append(this.popover.element);
    this.originalSpellcheck = field.getAttribute('spellcheck');

    this.listen();
    this.syncTimer = setInterval(() => {
      if (!document.hidden) this.sync();
    }, SYNC_INTERVAL);
    this.updateText();
  }

  /** Whether the field is still on the page and editable. */
  get isValid(): boolean {
    return this.field.isConnected && isEditableTextField(this.field);
  }

  destroy(): void {
    if (this.listeners.signal.aborted) return;
    this.listeners.abort();
    clearInterval(this.syncTimer);
    clearTimeout(this.checkTimer);
    clearTimeout(this.typingTimer);
    this.closePopover();
    this.overlay.hide();
    this.restoreNativeSpellcheck();
  }

  private listen(): void {
    const { signal } = this.listeners;
    const passive = { capture: true, passive: true, signal };

    this.field.addEventListener(
      'input',
      () => {
        this.onInput();
      },
      { signal },
    );
    this.field.addEventListener(
      'compositionend',
      () => {
        this.onInput();
      },
      { signal },
    );
    this.field.addEventListener(
      'blur',
      () => {
        this.stopTyping();
      },
      { signal },
    );

    window.addEventListener(
      'scroll',
      () => {
        this.onViewportChange();
      },
      passive,
    );
    window.addEventListener(
      'resize',
      () => {
        this.onViewportChange();
      },
      passive,
    );
    window.addEventListener(
      'pointermove',
      (event) => {
        this.onPointerMove(event);
      },
      passive,
    );
    window.addEventListener(
      'pointerdown',
      (event) => {
        this.onPointerDown(event);
      },
      passive,
    );
    document.documentElement.addEventListener(
      'pointerleave',
      () => {
        this.leaveIssue();
      },
      { signal },
    );
    window.addEventListener(
      'keydown',
      (event) => {
        this.onKeyDown(event);
      },
      { capture: true, signal },
    );
  }

  // Checking

  private onInput(): void {
    this.typing = true;
    clearTimeout(this.typingTimer);
    this.typingTimer = setTimeout(() => {
      this.stopTyping();
    }, TYPING_DELAY);
    this.updateText();
  }

  private stopTyping(): void {
    clearTimeout(this.typingTimer);
    if (!this.typing) return;
    this.typing = false;
    this.render();
  }

  private updateText(): void {
    // Never read a field that stopped qualifying, such as one that became a password field.
    const value = this.isValid ? this.field.value : '';
    if (value !== this.text) {
      this.closePopover();
      this.issues = rebaseIssues(this.issues, this.text, value);
      this.text = value;
      clearTimeout(this.checkTimer);
      this.checkTimer = setTimeout(() => void this.check(), CHECK_DELAY);
    }
    this.render();
  }

  /** Checks the current text. Runs one check at a time, so slow checks never pile up. */
  private async check(): Promise<void> {
    if (this.checking) {
      this.checkAgain = true;
      return;
    }
    this.checking = true;
    try {
      do {
        this.checkAgain = false;
        const { text } = this;
        const issues = text.length > MAX_LENGTH ? [] : await this.checker.check(text);
        if (this.listeners.signal.aborted) return;
        // If the text changed meanwhile, another check is already scheduled.
        if (text !== this.text) continue;

        if (text.length > MAX_LENGTH) this.restoreNativeSpellcheck();
        else this.replaceNativeSpellcheck();
        this.issues = issues;
        this.closePopover();
        this.render();
      } while (this.needsAnotherCheck());
    } catch (error) {
      // Without our engine, the browser's own spellcheck is better than nothing.
      if (!this.listeners.signal.aborted) this.restoreNativeSpellcheck();
      console.warn('localgrammar could not check this field.', error);
    } finally {
      this.checking = false;
    }
  }

  private needsAnotherCheck(): boolean {
    return this.checkAgain;
  }

  /** Turns off the browser's own underlines, which would overlap ours. */
  private replaceNativeSpellcheck(): void {
    if (this.field.spellcheck) this.field.spellcheck = false;
  }

  private restoreNativeSpellcheck(): void {
    if (this.originalSpellcheck === null) this.field.removeAttribute('spellcheck');
    else this.field.setAttribute('spellcheck', this.originalSpellcheck);
  }

  // Showing issues

  private render(): void {
    this.visibleIssues = this.issues.filter(
      (issue) => !this.ignored.has(this.ignoreKey(issue)) && !this.isBeingTyped(issue),
    );
    if (this.visibleIssues.length === 0) {
      this.closePopover();
      this.overlay.hide();
      return;
    }
    this.overlay.show(this.field);
    this.underlines.render(this.text, this.visibleIssues);
    this.underlines.setActive(this.openIssue);
  }

  /** Unfinished words look like mistakes, so leave the one being typed alone. */
  private isBeingTyped(issue: Issue): boolean {
    return this.typing && this.field.selectionEnd === issue.end;
  }

  private sync(): void {
    if (!this.isValid || this.field.value !== this.text) {
      this.updateText();
      return;
    }
    if (this.visibleIssues.length === 0) return;
    this.overlay.show(this.field);
    this.underlines.sync();
    // Close the popover if its text has moved out of view or been covered.
    if (this.openIssue && !this.underlines.anchorFor(this.openIssue)) this.closePopover();
  }

  private onViewportChange(): void {
    if (this.visibleIssues.length === 0) return;
    this.closePopover();
    this.underlines.sync();
  }

  // Popover

  private onPointerMove(event: PointerEvent): void {
    if (event.pointerType === 'touch') return;
    const target = event.composedPath()[0];
    if (this.isOverlayEvent(event)) {
      clearTimeout(this.closeTimer);
      this.closeTimer = undefined;
      return;
    }

    const issue =
      target === this.field && event.buttons === 0
        ? this.underlines.issueAt(event.clientX, event.clientY)
        : undefined;
    if (!issue || !this.visibleIssues.includes(issue)) {
      this.leaveIssue();
      return;
    }
    if (issue === this.openIssue) {
      clearTimeout(this.closeTimer);
      this.closeTimer = undefined;
      return;
    }
    if (issue === this.hoveredIssue) return;

    clearTimeout(this.openTimer);
    this.hoveredIssue = issue;
    this.openTimer = setTimeout(() => {
      this.openPopover(issue, event.clientY);
    }, HOVER_OPEN_DELAY);
  }

  private leaveIssue(): void {
    clearTimeout(this.openTimer);
    this.hoveredIssue = undefined;
    if (this.openIssue) {
      this.closeTimer ??= setTimeout(() => {
        this.closePopover();
      }, HOVER_CLOSE_DELAY);
    }
  }

  private onPointerDown(event: PointerEvent): void {
    if (this.isOverlayEvent(event)) return;
    const issue =
      event.composedPath()[0] === this.field && event.button === 0
        ? this.underlines.issueAt(event.clientX, event.clientY)
        : undefined;
    if (issue && this.visibleIssues.includes(issue)) this.openPopover(issue, event.clientY);
    else this.closePopover();
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !this.openIssue) return;
    // Close only our popover, not a dialog that the field may be in.
    event.preventDefault();
    event.stopImmediatePropagation();
    this.closePopover();
  }

  private isOverlayEvent(event: Event): boolean {
    return event.composedPath().includes(this.overlay.element);
  }

  private openPopover(issue: Issue, y: number): void {
    this.closePopover();
    const anchor = this.underlines.anchorFor(issue, y);
    if (!anchor) return;

    const { text } = this;
    this.openIssue = issue;
    this.underlines.setActive(issue);
    this.popover.show({
      issue,
      original: text.slice(issue.start, issue.end),
      fixes: issue.fixes.filter((fix) => fitsField(this.field, toEdit(issue, fix))),
      anchor,
      onFix: (fix) => {
        this.closePopover();
        applyEdit(this.field, toEdit(issue, fix), text);
        // A fix is finished text, so do not treat the word at the cursor as still being typed.
        this.stopTyping();
      },
      onIgnore: () => {
        this.ignored.add(this.ignoreKey(issue));
        this.closePopover();
        this.render();
      },
    });
  }

  private closePopover(): void {
    clearTimeout(this.openTimer);
    clearTimeout(this.closeTimer);
    this.closeTimer = undefined;
    this.hoveredIssue = undefined;
    if (!this.openIssue) return;
    this.openIssue = undefined;
    this.underlines.setActive(undefined);
    this.popover.hide();
  }

  private ignoreKey(issue: Issue): string {
    return JSON.stringify([issue.rule, this.text.slice(issue.start, issue.end)]);
  }
}
