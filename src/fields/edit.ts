import type { Fix, Issue } from '../engine/types';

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

export function applyToText(edit: Edit, text: string): string {
  return text.slice(0, edit.start) + edit.text + text.slice(edit.end);
}

/** Where an offset ends up after an edit. Offsets inside the replaced text move to its end. */
export function mapOffset(offset: number, edit: Edit): number {
  if (offset <= edit.start) return offset;
  if (offset < edit.end) return edit.start + edit.text.length;
  return offset + edit.text.length - (edit.end - edit.start);
}

/** Shrinks an edit of `text` to the characters that really change, without splitting any. */
export function trimEdit(edit: Edit, text: string): Edit {
  const before = Array.from(text.slice(edit.start, edit.end));
  const after = Array.from(edit.text);
  const shortest = Math.min(before.length, after.length);

  let prefix = 0;
  while (prefix < shortest && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (suffix < shortest - prefix && before.at(-1 - suffix) === after.at(-1 - suffix)) suffix++;

  return {
    start: edit.start + before.slice(0, prefix).join('').length,
    end: edit.end - before.slice(before.length - suffix).join('').length,
    text: after.slice(prefix, after.length - suffix).join(''),
  };
}

/** Edits that can be made the way the user makes them, keeping the browser's undo history. */
export type EditingCommand =
  | { inputType: 'insertText'; text: string }
  | { inputType: 'deleteContentBackward' }
  | { inputType: 'insertParagraph' }
  | { inputType: 'insertLineBreak' };

/** The `execCommand` name for each command. */
const EXEC_COMMANDS: Readonly<Record<EditingCommand['inputType'], string>> = {
  insertText: 'insertText',
  deleteContentBackward: 'delete',
  insertParagraph: 'insertParagraph',
  insertLineBreak: 'insertLineBreak',
};

/**
 * Replaces the selected text in a field, following the same steps as real typing.
 *
 * @param targetRanges What is replaced, for rich text. Form fields have none.
 * @returns Whether the browser made the edit, rather than the page handling or blocking it.
 */
export function replaceSelection(
  field: HTMLElement,
  text: string,
  targetRanges: StaticRange[] = [],
): boolean {
  const command: EditingCommand =
    text === '' ? { inputType: 'deleteContentBackward' } : { inputType: 'insertText', text };
  return runEditingCommand(field, command, targetRanges);
}

/**
 * Edits a field at its selection, following the same steps as real typing.
 *
 * Browsers fire `beforeinput` when the user types, but Chrome does not when a script edits. Editors
 * such as Slate update their own document in response to it, and cancel it when they handle the
 * edit themselves. Without it, the page would show the edit while the editor kept the old text.
 *
 * @param targetRanges What is replaced, for rich text. Form fields have none.
 * @returns Whether the browser made the edit, rather than the page handling or blocking it.
 */
export function runEditingCommand(
  field: HTMLElement,
  command: EditingCommand,
  targetRanges: StaticRange[] = [],
): boolean {
  const data = command.inputType === 'insertText' ? command.text : null;
  const proceed = field.dispatchEvent(
    new InputEvent('beforeinput', {
      inputType: command.inputType,
      data,
      targetRanges,
      bubbles: true,
      cancelable: true,
      composed: true,
    }),
  );
  if (!proceed) return false;

  // execCommand is deprecated but has no replacement: it is the only way to edit a field that keeps
  // the browser's undo history. It also fires the `input` event that frameworks rely on.
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  return document.execCommand(EXEC_COMMANDS[command.inputType], false, data ?? undefined);
}
