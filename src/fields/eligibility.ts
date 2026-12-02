/** A plain-text field whose content localgrammar can check. */
export type TextField = HTMLTextAreaElement | HTMLInputElement;

/** Embedded code editors and terminals, which use hidden textareas to capture typing. */
const CODE_EDITORS = '.monaco-editor, .CodeMirror, .cm-editor, .ace_editor, .xterm';

/** `inputmode` values that mean the field does not hold prose. */
const NON_PROSE_INPUT_MODES = new Set(['none', 'tel', 'url', 'email', 'numeric', 'decimal']);

/** Roles that mean the field does not hold prose. */
const NON_PROSE_ROLES = new Set(['searchbox', 'spinbutton']);

/** `autocomplete` values for credentials, payment, and personal details. */
const PERSONAL_AUTOCOMPLETE =
  /^(cc-.+|.*password|one-time-code|username|webauthn|email|tel(-.+)?|url|impp|(.+-)?name|nickname|organization|street-address|address-.+|country|postal-code|bday(-.+)?|sex|photo|transaction-.+|language)$/;

/** Fields smaller than this are helper elements rather than places to write. */
const MIN_WIDTH = 40;
const MIN_HEIGHT = 12;

/** Fields that have ever hidden what is typed. A "show password" button can reveal them. */
const secretFields = new WeakSet<Element>();

/** Whether text is shown as dots, which pages also do without a password input. */
export function isMasked(style: CSSStyleDeclaration): boolean {
  const masking = style.getPropertyValue('-webkit-text-security');
  return masking !== '' && masking !== 'none';
}

function isSecret(field: Element): boolean {
  const isHidden =
    (field instanceof HTMLInputElement && field.type === 'password') ||
    isMasked(getComputedStyle(field));
  if (isHidden) secretFields.add(field);
  return secretFields.has(field);
}

/** Whether the element is a text field that can currently be edited. */
export function isEditableTextField(target: unknown): target is TextField {
  if (target instanceof HTMLInputElement) {
    if (isSecret(target) || target.type !== 'text') return false;
  } else if (!(target instanceof HTMLTextAreaElement)) {
    return false;
  }
  return !target.disabled && !target.readOnly && !isSecret(target);
}

/** Whether the element is rich text that can currently be edited. */
export function isEditableRichText(element: HTMLElement): boolean {
  return element.isContentEditable && element.ariaReadOnly !== 'true' && !isSecret(element);
}

/**
 * The editable field that an event target belongs to, or null.
 *
 * Inside rich text this is the outermost editable element, which holds the whole document.
 */
export function findField(target: unknown): HTMLElement | null {
  if (isEditableTextField(target)) return target;
  if (!(target instanceof HTMLElement) || !isEditableRichText(target)) return null;

  let host = target;
  while (host.parentElement?.isContentEditable) host = host.parentElement;
  // In design mode the whole document is editable, including its head.
  return host === document.documentElement ? document.body : host;
}

/** Whether localgrammar should start checking a field. */
export function isCheckable(field: HTMLElement): boolean {
  return (
    // Pages turn spellcheck off for fields that hold code, names, or identifiers.
    field.spellcheck &&
    !NON_PROSE_INPUT_MODES.has(field.inputMode) &&
    !NON_PROSE_ROLES.has(field.role ?? '') &&
    !holdsPersonalDetails(field) &&
    field.closest(CODE_EDITORS) === null &&
    field.offsetWidth >= MIN_WIDTH &&
    field.offsetHeight >= MIN_HEIGHT
  );
}

function holdsPersonalDetails(field: HTMLElement): boolean {
  const tokens = (field.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/);
  return tokens.some((token) => PERSONAL_AUTOCOMPLETE.test(token));
}
