import type { Fix, Issue } from '../engine/types';
import type { TextField } from './eligibility';

/** Replaces the text between two UTF-16 offsets. */
export interface Edit {
  start: number;
  end: number;
  text: string;
}

export function toEdit(issue: Issue, fix: Fix): Edit {
  switch (fix.kind) {
    case 'replace':
      return { start: issue.start, end: issue.end, text: fix.text };
    case 'remove':
      return { start: issue.start, end: issue.end, text: '' };
    case 'insert-after':
      return { start: issue.end, end: issue.end, text: fix.text };
  }
}

/** Where an offset ends up after an edit. Offsets inside the replaced text move to its end. */
export function mapOffset(offset: number, edit: Edit): number {
  if (offset <= edit.start) return offset;
  if (offset < edit.end) return edit.start + edit.text.length;
  return offset + edit.text.length - (edit.end - edit.start);
}

/** Whether the edit respects the field's `maxlength`, which would otherwise cut the text short. */
export function fitsField(field: TextField, edit: Edit): boolean {
  const length = field.value.length + edit.text.length - (edit.end - edit.start);
  return field.maxLength < 0 || length <= field.maxLength || length <= field.value.length;
}

/**
 * Applies an edit as if the user had typed it, keeping their cursor and scroll position.
 *
 * Does nothing if the field no longer contains `expected`.
 */
export function applyEdit(field: TextField, edit: Edit, expected: string): void {
  // Focusing can run page code that changes the field, so compare the text afterwards.
  field.focus({ preventScroll: true });
  if (field.value !== expected || !fitsField(field, edit)) return;

  const { scrollLeft, scrollTop } = field;
  const selectionStart = mapOffset(field.selectionStart ?? edit.end, edit);
  const selectionEnd = mapOffset(field.selectionEnd ?? edit.end, edit);
  const direction = field.selectionDirection ?? 'none';

  field.setSelectionRange(edit.start, edit.end);
  // execCommand is deprecated but has no replacement: it is the only way to edit a field that keeps
  // the browser's undo history. It also fires the events that frameworks such as React rely on.
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  document.execCommand(edit.text === '' ? 'delete' : 'insertText', false, edit.text);

  const result = expected.slice(0, edit.start) + edit.text + expected.slice(edit.end);
  if (field.value !== result) return; // The page handled the edit in its own way.
  field.setSelectionRange(selectionStart, selectionEnd, direction);
  field.scrollTo({ left: scrollLeft, top: scrollTop, behavior: 'instant' });
}
