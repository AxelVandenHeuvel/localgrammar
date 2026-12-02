import { rebaseIssues, reuseIssues } from '../engine/rebase';
import { ParagraphChecker } from '../engine/paragraph-checker';
import type { Checker, Fix, Issue } from '../engine/types';
import { toEdit } from '../fields/edit';
import type { Field } from '../fields/field';
import { Overlay } from '../ui/overlay';
import { SuggestionPopover } from '../ui/popover';
import type { Underlines } from '../ui/underlines';

/** How long to wait after a change before checking. */
const CHECK_DELAY = 150;
/** How long after the last keystroke the word at the cursor may be underlined. */
const TYPING_DELAY = 1000;
/** How often to look for changes that fire no event, such as the field moving or being cleared. */
const SYNC_INTERVAL = 200;
/** How often to look for changes that cannot be observed, such as styles that hide text. */
const REFRESH_INTERVAL = 2000;
const HOVER_OPEN_DELAY = 150;
/** Long enough to move the pointer across the gap between the underline and the popover. */
const HOVER_CLOSE_DELAY = 250;

/** Checks one field and shows its issues, from creation until {@link destroy}. */
export class FieldSession {
  private readonly checker: Checker;
  private readonly overlay = new Overlay();
  private readonly popover = new SuggestionPopover();
  private readonly underlines: Underlines;
  private readonly listeners = new AbortController();
  private readonly originalSpellcheck: string | null;
  private readonly syncTimer: ReturnType<typeof setInterval>;
  private readonly refreshTimer: ReturnType<typeof setInterval>;
  private updateFrame: number | undefined;

  /** The text that `issues` refers to. */
  private text = '';
  private isTooLong = false;
  private issues: Issue[] = [];
  private visibleIssues: Issue[] = [];

  private checking = false;
  private checkAgain = false;
  private checkTimer: ReturnType<typeof setTimeout> | undefined;

  /** Whether the user is composing text, for example in Japanese, which edits would disrupt. */
  private composing = false;
  private typing = false;
  private typingTimer: ReturnType<typeof setTimeout> | undefined;

  /** The issue whose popover is open. */
  private openIssue: Issue | undefined;
  /** The issue whose popover is about to open. */
  private hoveredIssue: Issue | undefined;
  private openTimer: ReturnType<typeof setTimeout> | undefined;
  private closeTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * @param createUnderlines Creates the kind of underlines that suits the field.
   * @param ignored Keys of issues the user ignored, shared by every field on the page.
   */
  constructor(
    readonly field: Field,
    createUnderlines: (overlay: Overlay) => Underlines,
    checker: Checker,
    private readonly ignored: Set<string>,
  ) {
    this.checker = new ParagraphChecker(checker);
    this.underlines = createUnderlines(this.overlay);
    this.overlay.append(this.popover.element);
    this.originalSpellcheck = field.element.getAttribute('spellcheck');

    this.listen();
    this.syncTimer = setInterval(() => {
      if (!document.hidden) this.sync();
    }, SYNC_INTERVAL);
    this.refreshTimer = setInterval(() => {
      if (document.hidden) return;
      this.field.invalidate();
      this.updateText();
    }, REFRESH_INTERVAL);
    this.updateText();
  }

  destroy(): void {
    if (this.listeners.signal.aborted) return;
    this.listeners.abort();
    this.restoreNativeSpellcheck();
    clearInterval(this.syncTimer);
    clearInterval(this.refreshTimer);
    if (this.updateFrame !== undefined) cancelAnimationFrame(this.updateFrame);
    clearTimeout(this.checkTimer);
    clearTimeout(this.typingTimer);
    this.closePopover();
    this.underlines.clear();
    this.overlay.hide();
  }

  private listen(): void {
    const { signal } = this.listeners;
    const passive = { capture: true, passive: true, signal };
    const { element } = this.field;

    this.field.observe(() => {
      this.scheduleUpdate();
    }, signal);
    element.addEventListener(
      'compositionstart',
      () => {
        this.composing = true;
        this.closePopover();
      },
      { signal },
    );
    // Editors that cancel the browser's editing and do their own never fire `input`.
    element.addEventListener(
      'beforeinput',
      () => {
        this.startTyping();
      },
      { signal },
    );
    element.addEventListener(
      'input',
      () => {
        this.onInput();
      },
      { signal },
    );
    element.addEventListener(
      'compositionend',
      () => {
        this.composing = false;
        this.onInput();
      },
      { signal },
    );
    element.addEventListener(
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
    this.startTyping();
    this.scheduleUpdate();
  }

  /** Updates before the next paint, once for however many changes happen until then. */
  private scheduleUpdate(): void {
    this.updateFrame ??= requestAnimationFrame(() => {
      this.updateFrame = undefined;
      this.updateText();
    });
  }

  private startTyping(): void {
    this.typing = true;
    clearTimeout(this.typingTimer);
    this.typingTimer = setTimeout(() => {
      this.stopTyping();
    }, TYPING_DELAY);
  }

  private stopTyping(): void {
    clearTimeout(this.typingTimer);
    if (!this.typing) return;
    this.typing = false;
    this.render();
  }

  private updateText(): void {
    // Never read a field that stopped qualifying, such as one that became a password field.
    const value = this.field.isValid ? this.field.readText() : '';
    const text = value ?? '';
    const isTooLong = value === null;
    if (text !== this.text || isTooLong !== this.isTooLong) {
      this.closePopover();
      this.issues = rebaseIssues(this.issues, this.text, text);
      this.text = text;
      this.isTooLong = isTooLong;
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
        const issues = await this.checker.check(text);
        if (this.listeners.signal.aborted) return;
        // If the text changed meanwhile, another check is already scheduled.
        if (text !== this.text) continue;

        if (this.isTooLong) this.restoreNativeSpellcheck();
        else this.replaceNativeSpellcheck();
        this.issues = reuseIssues(this.issues, issues);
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
    if (this.field.element.spellcheck) this.field.element.spellcheck = false;
  }

  private restoreNativeSpellcheck(): void {
    const { element } = this.field;
    if (this.originalSpellcheck === null) element.removeAttribute('spellcheck');
    else element.setAttribute('spellcheck', this.originalSpellcheck);
  }

  // Showing issues

  private render(): void {
    // Unfinished words look like mistakes, so leave the one being typed alone.
    const typingAt = this.typing ? this.field.caret : null;
    this.visibleIssues = this.issues.filter(
      (issue) => issue.end !== typingAt && !this.ignored.has(this.ignoreKey(issue)),
    );
    if (this.openIssue && !this.visibleIssues.includes(this.openIssue)) this.closePopover();
    if (this.visibleIssues.length === 0) {
      this.closePopover();
      this.underlines.clear();
      this.overlay.hide();
      return;
    }
    if (this.underlines.needsOverlay) this.overlay.show(this.field.element);
    this.underlines.render(this.text, this.visibleIssues);
    this.underlines.setActive(this.openIssue);
  }

  private sync(): void {
    if (!this.field.isValid || (this.field.readText() ?? '') !== this.text) {
      this.updateText();
      return;
    }
    if (this.visibleIssues.length === 0) return;
    if (this.underlines.needsOverlay || this.openIssue) this.overlay.show(this.field.element);
    this.underlines.sync();
    // Close the popover if its text has moved out of view or been covered.
    if (this.openIssue && !this.underlines.anchorFor(this.openIssue)) this.closePopover();
  }

  private onViewportChange(): void {
    if (this.visibleIssues.length === 0) return;
    this.closePopover();
    if (this.field.isValid) this.underlines.sync();
  }

  // Popover

  private onPointerMove(event: PointerEvent): void {
    if (event.pointerType === 'touch') return;
    if (this.isOverlayEvent(event)) {
      clearTimeout(this.closeTimer);
      this.closeTimer = undefined;
      return;
    }

    const issue = event.buttons === 0 ? this.issueAt(event) : undefined;
    if (!issue) {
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
    const issue = event.button === 0 ? this.issueAt(event) : undefined;
    if (issue) this.openPopover(issue, event.clientY);
    else this.closePopover();
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !this.openIssue) return;
    // Close only our popover, not a dialog that the field may be in.
    event.preventDefault();
    event.stopImmediatePropagation();
    this.closePopover();
  }

  private issueAt(event: PointerEvent): Issue | undefined {
    if (!event.composedPath().includes(this.field.element)) return undefined;
    return this.underlines.issueAt(event.clientX, event.clientY);
  }

  private isOverlayEvent(event: Event): boolean {
    return event.composedPath().includes(this.overlay.element);
  }

  private openPopover(issue: Issue, y: number): void {
    this.closePopover();
    if (this.composing) return;
    const anchor = this.underlines.anchorFor(issue, y);
    if (!anchor) return;

    const { text } = this;
    this.openIssue = issue;
    this.overlay.show(this.field.element);
    this.underlines.setActive(issue);
    this.popover.show({
      issue,
      original: text.slice(issue.start, issue.end),
      fixes: issue.fixes.filter((fix) => this.field.canApply(toEdit(issue, fix))),
      anchor,
      onFix: (fix) => {
        this.closePopover();
        void this.applyFix(issue, fix, text);
      },
      onIgnore: () => {
        this.ignored.add(this.ignoreKey(issue));
        this.closePopover();
        this.render();
      },
    });
  }

  private async applyFix(issue: Issue, fix: Fix, text: string): Promise<void> {
    if (this.composing) return;
    await this.field.apply(toEdit(issue, fix), text);
    // A fix is finished text, so do not treat the word at the cursor as still being typed.
    if (!this.listeners.signal.aborted) this.stopTyping();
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
    if (!this.underlines.needsOverlay) this.overlay.hide();
  }

  private ignoreKey(issue: Issue): string {
    return JSON.stringify([issue.rule, this.text.slice(issue.start, issue.end)]);
  }
}
