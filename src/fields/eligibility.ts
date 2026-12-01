/** A plain-text field whose content localgrammar can check. */
export type TextField = HTMLTextAreaElement | HTMLInputElement;

/** Embedded code editors and terminals, which use hidden textareas to capture typing. */
const CODE_EDITORS = '.monaco-editor, .CodeMirror, .cm-editor, .ace_editor, .xterm';

/** `inputmode` values that mean the field does not hold prose. */
const NON_PROSE_INPUT_MODES = new Set(['none', 'tel', 'url', 'email', 'numeric', 'decimal']);

/** `autocomplete` values for credentials, payment, and personal details. */
const PERSONAL_AUTOCOMPLETE =
  /^(cc-.+|.*password|one-time-code|username|webauthn|email|tel(-.+)?|url|impp|(.+-)?name|nickname|organization|street-address|address-.+|country|postal-code|bday(-.+)?|sex|photo|transaction-.+|language)$/;

/** Fields smaller than this are helper elements rather than places to write. */
const MIN_WIDTH = 40;
const MIN_HEIGHT = 12;

/** Inputs that have ever been password fields. A "show password" button turns them into text. */
const passwordInputs = new WeakSet<Element>();

/** Whether the element is a text field that can currently be edited. */
export function isEditableTextField(target: unknown): target is TextField {
  if (target instanceof HTMLInputElement) {
    if (target.type === 'password') passwordInputs.add(target);
    if (target.type !== 'text' || passwordInputs.has(target)) return false;
  } else if (!(target instanceof HTMLTextAreaElement)) {
    return false;
  }
  return !target.disabled && !target.readOnly;
}

/** Whether localgrammar should start checking the element. */
export function isCheckableField(target: unknown): target is TextField {
  return (
    isEditableTextField(target) &&
    // Pages turn spellcheck off for fields that hold code, names, or identifiers.
    target.spellcheck &&
    !NON_PROSE_INPUT_MODES.has(target.inputMode) &&
    !holdsPersonalDetails(target) &&
    target.closest(CODE_EDITORS) === null &&
    target.clientWidth >= MIN_WIDTH &&
    target.clientHeight >= MIN_HEIGHT
  );
}

function holdsPersonalDetails(field: TextField): boolean {
  const tokens = (field.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/);
  return tokens.some((token) => PERSONAL_AUTOCOMPLETE.test(token));
}
