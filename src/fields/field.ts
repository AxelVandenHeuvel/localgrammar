import type { Edit } from './edit';

/** Longer texts are left to the browser's spellcheck, because reading them slows down typing. */
export const MAX_LENGTH = 30_000;

/** A place on the page where the user writes, whatever kind of element it is. */
export interface Field {
  readonly element: HTMLElement;

  /** Whether the field is still on the page and editable. */
  readonly isValid: boolean;

  /** Whether the field has focus, so editing it does not move focus away from somewhere else. */
  readonly hasFocus: boolean;

  /** The cursor's offset in the text, or the end of the selection. */
  readonly caret: number | null;

  /**
   * The text to check, or null if it is longer than {@link MAX_LENGTH}.
   *
   * All offsets refer to this text.
   */
  readText(): string | null;

  /** Makes the next read start over, in case something changed that cannot be observed. */
  invalidate(): void;

  /**
   * Calls back when the content changes, including changes that fire no `input` event.
   *
   * Fields that cannot be observed never call back, so their text must also be polled.
   */
  observe(onChange: () => void, signal: AbortSignal): void;

  /** Whether an edit can be applied without damaging the rest of the content. */
  canApply(edit: Edit): boolean;

  /**
   * Applies an edit as if the user had typed it, keeping their cursor position and undo history.
   *
   * Does nothing if the text is no longer `expected`. The user must never be able to type while
   * the edited text is selected, because that would replace it.
   *
   * @returns Whether the edit was made.
   */
  apply(edit: Edit, expected: string): Promise<boolean>;
}
