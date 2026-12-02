import { type Edit, applyToText, mapOffset, replaceSelection } from './edit';
import { type TextField, isEditableTextField } from './eligibility';
import { type Field, MAX_LENGTH } from './field';

/** A `textarea` or text `input`. */
export class PlainField implements Field {
  constructor(readonly element: TextField) {}

  get isValid(): boolean {
    return this.element.isConnected && isEditableTextField(this.element);
  }

  get hasFocus(): boolean {
    const root = this.element.getRootNode() as Document | ShadowRoot;
    return root.activeElement === this.element;
  }

  get caret(): number | null {
    return this.element.selectionEnd;
  }

  readText(): string | null {
    const { value } = this.element;
    return value.length > MAX_LENGTH ? null : value;
  }

  invalidate(): void {
    // Nothing is cached.
  }

  observe(): void {
    // Nothing reports changes that scripts make to a form field's value.
  }

  /** Whether the edit respects `maxlength`, which would otherwise cut the text short. */
  canApply(edit: Edit): boolean {
    const { maxLength, value } = this.element;
    const length = applyToText(edit, value).length;
    return maxLength < 0 || length <= maxLength || length <= value.length;
  }

  apply(edit: Edit, expected: string): Promise<boolean> {
    return Promise.resolve(this.applyNow(edit, expected));
  }

  private applyNow(edit: Edit, expected: string): boolean {
    const { element } = this;
    // Focusing can run page code that changes the field, so compare the text afterwards.
    element.focus({ preventScroll: true });
    if (!this.isValid || element.value !== expected || !this.canApply(edit)) return false;

    const { scrollLeft, scrollTop } = element;
    const selectionStart = element.selectionStart ?? edit.end;
    const selectionEnd = element.selectionEnd ?? edit.end;
    const direction = element.selectionDirection ?? 'none';

    element.setSelectionRange(edit.start, edit.end);
    replaceSelection(element, edit.text);

    const isApplied = element.value === applyToText(edit, expected);
    if (isApplied) {
      element.setSelectionRange(
        mapOffset(selectionStart, edit),
        mapOffset(selectionEnd, edit),
        direction,
      );
    } else if (element.value === expected) {
      // The page blocked the edit. Its text must not stay selected, or the next key replaces it.
      element.setSelectionRange(selectionStart, selectionEnd, direction);
    } else {
      // The page handled the edit in its own way, so only make sure that nothing is selected.
      const end = element.selectionEnd ?? element.value.length;
      element.setSelectionRange(end, end);
      return false;
    }
    element.scrollTo({ left: scrollLeft, top: scrollTop, behavior: 'instant' });
    return isApplied;
  }
}
