import type { BrowserContext, Page } from '@playwright/test';

import { bundleEditor } from './editors/bundle';
import type { Content } from './editors/harness';
import { expect, test } from './fixtures';
import { setAutoFix } from './page';

const URL = 'https://localgrammar.test/';
const LINE_HEIGHT = 30;

// The second misspelling is split by formatting.
const CONTENT: Content = [
  [{ text: 'There is a problm here.' }],
  [{ text: 'Another pro' }, { text: 'blm', bold: true }, { text: ' too.' }],
];
const FIRST = 'There is a problm here.';
const SECOND = 'Another problm too.';
const FIRST_FIXED = 'There is a problem here.';
const SECOND_FIXED = 'Another problem too.';

const editors = [
  { name: 'ProseMirror', file: 'prosemirror.ts', bold: 'blm' },
  { name: 'Lexical', file: 'lexical.ts', bold: 'blm' },
  { name: 'Slate', file: 'slate.ts', bold: 'blm' },
  { name: 'Quill', file: 'quill.ts', bold: 'blm' },
  { name: 'React textarea', file: 'react-textarea.ts', bold: '' },
];

// Every paragraph is exactly one line of LINE_HEIGHT, so clicks can target a line by its index.
const pageFor = (
  content: Content,
) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Test</title>
  <style>
    #editor * { margin: 0; line-height: ${String(LINE_HEIGHT)}px; }
    #editor [contenteditable], #editor textarea {
      box-sizing: border-box; width: 600px; height: 120px; padding: 0; border: 0;
      font: 16px/${String(LINE_HEIGHT)}px sans-serif; white-space: pre-wrap;
    }
  </style>
  <div id="editor"></div>
  <script type="application/json" id="content">${JSON.stringify(content)}</script>
  <script src="/editor.js"></script>`;

// An editor that reports an error is broken, even if its content still looks right.
const errors: string[] = [];
test.beforeEach(() => {
  errors.length = 0;
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

/** Opens an editor on a fake website that never touches the network. */
async function open(
  context: BrowserContext,
  file: string,
  content: Content = CONTENT,
): Promise<Page> {
  const script = await bundleEditor(file);
  await context.route(`${URL}**`, (route) =>
    route.request().url() === `${URL}editor.js`
      ? route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: script })
      : route.fulfill({ contentType: 'text/html', body: pageFor(content) }),
  );
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) errors.push(message.text());
  });
  await page.goto(URL);
  expect(errors).toEqual([]);
  await page.waitForFunction('window.getModelText');
  return page;
}

const editable = (page: Page) => page.locator('#editor :is([contenteditable="true"], textarea)');
const popover = (page: Page) => page.locator('localgrammar-overlay .popover');

interface DocumentState {
  text: string;
  bold: string;
}

/** What the editor's own state says the document is. */
async function readModel(page: Page): Promise<DocumentState> {
  return page.evaluate<DocumentState>(
    '({ text: window.getModelText(), bold: window.getModelBold() })',
  );
}

/** What the user sees. */
async function readDom(page: Page): Promise<DocumentState> {
  return editable(page).evaluate((root) => {
    if (root instanceof HTMLTextAreaElement) return { text: root.value, bold: '' };
    const text = Array.from(root.children, (paragraph) => paragraph.textContent).join('\n');
    let bold = '';
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const parent = walker.currentNode.parentElement;
      if (parent && Number(getComputedStyle(parent).fontWeight) >= 600) {
        bold += walker.currentNode.textContent ?? '';
      }
    }
    return { text, bold };
  });
}

/** Waits until both the editor's model and the DOM hold exactly this document. */
async function expectDocument(page: Page, lines: string[], bold: string): Promise<void> {
  const expected = { text: lines.join('\n'), bold };
  await expect
    .poll(async () => ({ model: await readModel(page), dom: await readDom(page) }))
    .toEqual({ model: expected, dom: expected });
}

async function press(page: Page, key: string, times: number): Promise<void> {
  for (let i = 0; i < times; i++) await page.keyboard.press(key);
}

/** Puts the caret at the end of a line by clicking in the empty space after its text. */
async function clickLineEnd(page: Page, line: number): Promise<void> {
  const box = await editable(page).boundingBox();
  if (!box) throw new Error('The editor is not visible');
  await page.mouse.click(box.x + box.width - 20, box.y + LINE_HEIGHT * (line + 0.5));
}

interface Underline {
  text: string;
  x: number;
  y: number;
}

/** The underlined text and its center, in document order. */
async function underlines(page: Page): Promise<Underline[]> {
  const found = await editable(page).evaluate((root) => {
    const center = (box: DOMRect) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

    if (root instanceof HTMLTextAreaElement) {
      const overlay = document.querySelector('localgrammar-overlay')?.shadowRoot;
      return Array.from(overlay?.querySelectorAll('.mark') ?? [], (mark) => {
        const box = mark.getBoundingClientRect();
        const { x, y } = center(box);
        const start = document.caretPositionFromPoint(box.left + 0.5, y)?.offset;
        const end = document.caretPositionFromPoint(box.right - 0.5, y)?.offset;
        return { text: root.value.slice(start, end), x, y };
      });
    }

    const highlight = CSS.highlights.get('localgrammar-spelling') ?? [];
    return Array.from(highlight as Iterable<Range>, (range) => ({
      text: range.toString(),
      ...center(range.getBoundingClientRect()),
    }));
  });
  return found.sort((a, b) => a.y - b.y);
}

async function expectUnderlined(page: Page, texts: string[]): Promise<void> {
  await expect
    .poll(async () => (await underlines(page)).map((underline) => underline.text))
    .toEqual(texts);
}

/** Fixes the misspelling on a line the way a user does. Both must still be there. */
async function fixLine(page: Page, line: 0 | 1): Promise<void> {
  await expectUnderlined(page, ['problm', 'problm']);
  const underline = (await underlines(page))[line];
  if (!underline) throw new Error(`Line ${String(line)} has no underline`);
  await page.mouse.move(underline.x, underline.y);
  await popover(page).getByRole('button', { name: 'problem', exact: true }).click();
}

for (const { name, file, bold } of editors) {
  const isRich = bold !== '';

  test.describe(name, () => {
    test('smoke: shows its content, and keyboard edits and undo reach its model', async ({
      context,
    }) => {
      const page = await open(context, file);
      await expectDocument(page, [FIRST, SECOND], bold);
      // The extension skips fields that opt out of spellcheck.
      expect(await editable(page).evaluate((element: HTMLElement) => element.spellcheck)).toBe(
        true,
      );

      await clickLineEnd(page, 1);
      await page.keyboard.type(' More text.');
      await expectDocument(page, [FIRST, `${SECOND} More text.`], bold);

      // Editors may split typing into several undo steps, down to one per character.
      await expect(async () => {
        await page.keyboard.press('ControlOrMeta+z');
        expect((await readModel(page)).text).toBe(`${FIRST}\n${SECOND}`);
      }).toPass({ intervals: [50], timeout: 5000 });
      await expectDocument(page, [FIRST, SECOND], bold);

      // The initial content is not an undo step, so undo cannot remove it.
      await page.keyboard.press('ControlOrMeta+z');
      // Undo also restores the selection the editor had before typing. After typing this soon
      // after a click, ProseMirror may not have seen that click yet, so place the caret again.
      await clickLineEnd(page, 1);
      await page.keyboard.type('!');
      await expectDocument(page, [FIRST, `${SECOND}!`], bold);
    });

    // Uses no extension code. If this passes and a fix fails, the fixture is not to blame.
    test('smoke: replacing a word with the keyboard updates its model and can be undone', async ({
      context,
    }) => {
      const page = await open(context, file);
      await clickLineEnd(page, 0);
      await press(page, 'ArrowLeft', ' here.'.length);
      await press(page, 'Shift+ArrowLeft', 'problm'.length);
      await expect
        .poll(() =>
          editable(page).evaluate((root) =>
            root instanceof HTMLTextAreaElement
              ? root.value.slice(root.selectionStart, root.selectionEnd)
              : String(getSelection()),
          ),
        )
        .toBe('problm');

      await page.keyboard.insertText('problem');
      await expectDocument(page, [FIRST_FIXED, SECOND], bold);
      await page.keyboard.press('ControlOrMeta+z');
      await expectDocument(page, [FIRST, SECOND], bold);
    });

    test('underlines both misspellings', async ({ context }) => {
      const page = await open(context, file);
      await clickLineEnd(page, 1);
      await expectUnderlined(page, ['problm', 'problm']);
    });

    test('fixes a misspelling in the DOM and the model, which stay in sync', async ({
      context,
    }) => {
      const page = await open(context, file);
      await clickLineEnd(page, 1);
      await fixLine(page, 0);
      await expectDocument(page, [FIRST_FIXED, SECOND], bold);
      await expectUnderlined(page, ['problm']);

      await clickLineEnd(page, 1);
      await page.keyboard.type(' More text.');
      await expectDocument(page, [FIRST_FIXED, `${SECOND} More text.`], bold);
    });

    test('undoes a fix in one step', async ({ context }) => {
      const page = await open(context, file);
      await clickLineEnd(page, 1);
      await fixLine(page, 0);
      await expectDocument(page, [FIRST_FIXED, SECOND], bold);

      await page.keyboard.press('ControlOrMeta+z');
      await expectDocument(page, [FIRST, SECOND], bold);
      await expectUnderlined(page, ['problm', 'problm']);
    });

    test('never loses text typed while a fix is applied', async ({ context }) => {
      const page = await open(context, file);
      await clickLineEnd(page, 1);
      await expectUnderlined(page, ['problm', 'problm']);
      const underline = (await underlines(page))[0];
      if (!underline) throw new Error('There is no underline');
      await page.mouse.move(underline.x, underline.y);
      await popover(page).getByRole('button', { name: 'problem', exact: true }).hover();

      // Send the keys together with the click, so that they arrive as early as possible.
      await page.mouse.down();
      await Promise.all([page.mouse.up(), page.keyboard.type('abc')]);

      // Editors that render later keep their cursor at the fix until then, so keys are held back
      // and typed at the caret afterwards. They must never be lost or land at the fix.
      await expectDocument(page, [FIRST_FIXED, `${SECOND}abc`], bold);
      // It must also still be like that after everything has settled.
      await page.waitForTimeout(700);
      await expectDocument(page, [FIRST_FIXED, `${SECOND}abc`], bold);
    });

    test('fixes misspellings automatically while the user keeps typing', async ({ context }) => {
      await setAutoFix(context, { spelling: 'best-guess' });
      const page = await open(context, file);
      await clickLineEnd(page, 1);
      // Pauses between keys give each check time to finish while the user is still typing.
      await page.keyboard.type(' A problm, teh end', { delay: 180 });

      const fixedBold = isRich ? 'blem' : '';
      await expectDocument(page, [FIRST_FIXED, `${SECOND_FIXED} A problem, the end`], fixedBold);
      await page.keyboard.press('Enter');
      await page.keyboard.type('Next');
      await expectDocument(
        page,
        [FIRST_FIXED, `${SECOND_FIXED} A problem, the end`, 'Next'],
        fixedBold,
      );
    });

    test('fixes a misspelling after the editor has lost focus', async ({ context }) => {
      const page = await open(context, file);
      await clickLineEnd(page, 1);
      await expectUnderlined(page, ['problm', 'problm']);
      await editable(page).evaluate((element: HTMLElement) => {
        element.blur();
      });
      await fixLine(page, 0);
      await expectDocument(page, [FIRST_FIXED, SECOND], bold);

      await page.keyboard.press('ControlOrMeta+z');
      await expectDocument(page, [FIRST, SECOND], bold);
    });

    if (isRich) {
      test('removes a repeated word that is bold, and nothing else', async ({ context }) => {
        const page = await open(context, file, [
          [{ text: 'I went to the ' }, { text: 'the', bold: true }, { text: ' store.' }],
          [{ text: 'The end' }],
        ]);
        await clickLineEnd(page, 1);
        const readRepetition = () =>
          page.evaluate(() => {
            const [range] = CSS.highlights.get('localgrammar-grammar') ?? [];
            if (!(range instanceof Range)) return null;
            const box = range.getBoundingClientRect();
            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          });
        await expect.poll(readRepetition).not.toBeNull();
        const repetition = await readRepetition();
        if (!repetition) throw new Error('The repeated word is not underlined');

        await page.mouse.move(repetition.x, repetition.y);
        await popover(page).getByRole('button', { name: 'the', exact: true }).click();
        await expectDocument(page, ['I went to the store.', 'The end'], '');
      });

      test('keeps formatting when fixing a misspelling that is partly bold', async ({
        context,
      }) => {
        const page = await open(context, file);
        await clickLineEnd(page, 1);
        await fixLine(page, 1);
        await expectDocument(page, [FIRST, SECOND_FIXED], 'blem');

        await page.keyboard.press('ControlOrMeta+z');
        await expectDocument(page, [FIRST, SECOND], bold);
      });
    }

    test('keeps the caret at the end of the document after a fix', async ({ context }) => {
      const page = await open(context, file);
      await clickLineEnd(page, 1);
      await fixLine(page, 0);
      await expectDocument(page, [FIRST_FIXED, SECOND], bold);

      await page.keyboard.type(' More text.');
      await expectDocument(page, [FIRST_FIXED, `${SECOND} More text.`], bold);
    });

    test('keeps the caret after a fix earlier on the same line', async ({ context }) => {
      const page = await open(context, file);
      await clickLineEnd(page, 0);
      await fixLine(page, 0);
      await expectDocument(page, [FIRST_FIXED, SECOND], bold);

      await page.keyboard.type(' More text.');
      await expectDocument(page, [`${FIRST_FIXED} More text.`, SECOND], bold);
    });
  });
}
