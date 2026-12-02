import type { Locator, Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { highlighted, marks, open, pointAtHighlight, popover } from './page';

const TEXT = 'There is a problm here.';
const FIXED = TEXT.replace('problm', 'problem');

const editor = (content: string, attributes = '') =>
  `<div id="editor" contenteditable="true" ${attributes}>${content}</div>`;

/** Puts the cursor at the end of the editor. */
async function moveToEnd(field: Locator): Promise<void> {
  await field.evaluate((element) => {
    getSelection()?.selectAllChildren(element);
    getSelection()?.collapseToEnd();
  });
}

/** Fixes "problm" the way a user does. */
async function fixSpelling(page: Page): Promise<void> {
  await expect.poll(async () => (await highlighted(page)).spelling).toContain('problm');
  await pointAtHighlight(page, 'problm');
  await popover(page).getByRole('button', { name: 'problem', exact: true }).click();
}

test.describe('reading', () => {
  const cases: Record<string, [html: string, spelling: string[]]> = {
    'text across formatting': ['There is a pro<b>bl<i>m</i></b> here.', ['problm']],
    'lines made of blocks': [
      '<div>A problm</div><div>Another sentance</div>',
      ['problm', 'sentance'],
    ],
    'lines made of breaks': ['A problm<br>here<br><br>One sentance', ['problm', 'sentance']],
    'lists and tables': [
      '<ul><li>A problm</li></ul><table><tr><td>One sentance</td><td>Fine</td></tr></table>',
      ['problm', 'sentance'],
    ],
    'invisible characters inside a word': ['There is a pro\u200Bblm here.', ['pro\u200Bblm']],
    'emoji and accents before a word': ['Café 😀🎉, but the problm is here.', ['problm']],
    'links and inline elements': ['There is a <a href="#">problm</a> here.', ['problm']],
  };
  for (const [name, [html, spelling]] of Object.entries(cases)) {
    test(`handles ${name}`, async ({ context }) => {
      const page = await open(context, editor(html));
      await page.locator('#editor').focus();
      await expect.poll(() => highlighted(page)).toEqual({ spelling });
    });
  }

  // Each case also contains one real mistake, which proves that the text was checked.
  const ignored: Record<string, string> = {
    'spaces that are not visible': '\n  <p>\n    It is    fine\n    here.\n  </p>\n  ',
    'the boundary between blocks': '<p>We like the</p><p>The end is near.</p>',
    'code and quoted replies': `<pre>instal xyzzq</pre><p>Run <code>instal</code> now.</p>
      <blockquote type="cite">A sentance.</blockquote>`,
    'mentions that cannot be edited':
      '<p>Thanks to <span contenteditable="false">@Axlqz</span> for this.</p>',
    'hidden text': '<p>It is fine.<span style="display: none"> A sentance.</span></p>',
    'words around an image': '<p>Good<img alt="" width="20" height="9">morning to you.</p>',
    'words around something that cannot be edited': `<p>Good<span contenteditable="false" style="display: inline-block; width: 20px"
        ></span>morning to you.</p>`,
    'soft hyphens': '<p>A nor&shy;mal docu&shy;ment.</p>',
    'the cursor label of another person inside a word': `<p>It is nor<span contenteditable="false"
      ><span style="position: absolute">Bob</span></span>mal.</p>`,
    'empty images that hold the cursor': '<p>It is nor<img alt="">mal.</p>',
    'masked text': '<p>It is <span style="-webkit-text-security: disc">xyzzq</span> fine.</p>',
    // A fix would delete what is between the repeated words.
    'repeated words with hidden content in between':
      '<p>I went to the <span style="display: none">SECRET</span>the store.</p>',
    'repeated words with an image in between':
      '<p>I went to the <img alt="" width="20" height="9"> the store.</p>',
    'repeated words with a cursor label in between': `<p>I went to the <span contenteditable="false"
      ><span style="position: absolute">Bob</span></span>the store.</p>`,
    'parts that turn off spellcheck': '<p>It is <span spellcheck="false">xyzzq</span> fine.</p>',
  };
  for (const [name, html] of Object.entries(ignored)) {
    test(`reports nothing for ${name}`, async ({ context }) => {
      const page = await open(context, editor(`${html}<p>${TEXT}</p>`));
      await page.locator('#editor').focus();
      await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });
    });
  }

  const skipped: Record<string, string> = {
    'editors that turn off spellcheck': editor(TEXT, 'spellcheck="false"'),
    'read-only editors': editor(TEXT, 'aria-readonly="true"'),
    'code editors': `<div class="cm-editor">${editor(TEXT)}</div>`,
    'search boxes': editor(TEXT, 'role="searchbox"'),
    'masked editors': editor(TEXT, 'style="-webkit-text-security: disc"'),
  };
  for (const [name, html] of Object.entries(skipped)) {
    test(`skips ${name}`, async ({ context }) => {
      const page = await open(context, `${html}<textarea cols="60">${TEXT}</textarea>`);
      await page.locator('#editor').focus();
      await page.waitForTimeout(1000);
      expect(await highlighted(page)).toEqual({});

      await page.locator('textarea').focus();
      await expect(marks(page)).toHaveCount(1);
    });
  }
});

test.describe('underlines', () => {
  test('follow edits without changing the content', async ({ context }) => {
    const page = await open(context, editor(`<p>${TEXT}</p>`));
    const field = page.locator('#editor');
    await field.focus();
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });
    expect(await field.innerHTML()).toBe(`<p>${TEXT}</p>`);
    await expect(page.locator('localgrammar-overlay')).toHaveCount(0);

    await moveToEnd(field);
    await page.keyboard.type(' I went to the the store. ');
    await expect
      .poll(() => highlighted(page))
      .toEqual({ spelling: ['problm'], grammar: ['the the'] });
  });

  test('leave the word being typed alone until the user pauses', async ({ context }) => {
    const page = await open(context, editor('One sentance.'));
    const field = page.locator('#editor');
    await field.focus();
    await moveToEnd(field);
    // The engine is running once this appears, so the next check is fast.
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['sentance'] });

    await page.keyboard.type(' There is a problm');
    await page.waitForTimeout(600);
    expect(await highlighted(page)).toEqual({ spelling: ['sentance'] });
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['sentance', 'problm'] });
  });

  test('follow style and attribute changes', async ({ context }) => {
    const page = await open(
      context,
      editor(`<p id="a">${TEXT}</p><p id="b" style="display: none">One sentance.</p>`),
    );
    await page.locator('#editor').focus();
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });

    await page.locator('#b').evaluate((element) => {
      element.style.display = '';
    });
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm', 'sentance'] });
    await page.locator('#a').evaluate((element) => {
      element.setAttribute('contenteditable', 'false');
    });
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['sentance'] });
  });

  test('leave very long text to the browser until it gets shorter', async ({ context }) => {
    const page = await open(context, editor(`<p>${TEXT}</p><p id="long"></p>`));
    const field = page.locator('#editor');
    const long = page.locator('#long');
    await field.focus();
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });

    await long.evaluate((element) => {
      element.textContent = 'This is fine. '.repeat(2500);
    });
    await expect.poll(() => highlighted(page)).toEqual({});
    await expect(field).not.toHaveAttribute('spellcheck');

    await long.evaluate((element) => {
      element.textContent = '';
    });
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });
    await expect(field).toHaveAttribute('spellcheck', 'false');
  });

  test('work in the next editor after one is removed during scrolling', async ({ context }) => {
    const page = await open(
      context,
      `${editor(TEXT)}<div id="next" contenteditable="true">One sentance.</div>
      <div id="scroller" style="height: 50px; overflow: auto"><p style="height: 500px"></p></div>`,
    );
    await page.locator('#editor').focus();
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });

    await page.evaluate(() => {
      document.querySelector('#editor')?.remove();
      document.querySelector('#scroller')?.scrollTo(0, 100);
      document.querySelector('#scroller')?.dispatchEvent(new Event('scroll'));
    });
    await page.locator('#next').focus();
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['sentance'] });
  });

  test('survive content that is replaced by the same text', async ({ context }) => {
    const page = await open(context, editor(`<p>${TEXT}</p>`));
    const field = page.locator('#editor');
    await field.focus();
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });

    await field.evaluate((element) => {
      element.innerHTML = '<p>There is a <b>problm</b> here.</p>';
    });
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });
  });

  test('come back when the page removes their styles', async ({ context }) => {
    const page = await open(context, editor(TEXT));
    await page.locator('#editor').focus();
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });

    await page.evaluate(() => {
      document.adoptedStyleSheets = [];
      CSS.highlights.clear();
    });
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });
    expect(await page.evaluate(() => document.adoptedStyleSheets.length)).toBe(1);
  });

  test('are cleaned up when another field is used', async ({ context }) => {
    const page = await open(context, `${editor(TEXT)}<textarea cols="60">${TEXT}</textarea>`);
    const field = page.locator('#editor');
    await field.focus();
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });
    await expect(field).toHaveAttribute('spellcheck', 'false');

    await page.locator('textarea').focus();
    await expect(marks(page)).toHaveCount(1);
    expect(await highlighted(page)).toEqual({});
    expect(await page.evaluate(() => document.adoptedStyleSheets.length)).toBe(0);
    await expect(field).not.toHaveAttribute('spellcheck');
  });
});

test.describe('fixes', () => {
  test('keep the cursor in place and support undo', async ({ context }) => {
    const page = await open(context, editor(`<p>${TEXT}</p><p>The end</p>`));
    const field = page.locator('#editor');
    await field.focus();
    await moveToEnd(field);
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });

    await pointAtHighlight(page, 'problm');
    await expect(popover(page)).toContainText('Spelling');
    expect(await highlighted(page)).toHaveProperty('active-spelling', ['problm']);
    await popover(page).getByRole('button', { name: 'problem', exact: true }).click();
    await expect(field.locator('p').first()).toHaveText(FIXED);
    await expect.poll(() => highlighted(page)).toEqual({});
    await expect(page.locator('localgrammar-overlay')).toHaveCount(0);

    await page.keyboard.type('!');
    await expect(field.locator('p').last()).toHaveText('The end!');
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(field.locator('p').first()).toHaveText(TEXT);
  });

  test('keep the cursor on an empty line', async ({ context }) => {
    const page = await open(context, editor(`<div>${TEXT}</div><div><br></div>`));
    const field = page.locator('#editor');
    await field.focus();
    await page.evaluate(() => {
      getSelection()?.collapse(document.querySelector('#editor > div:last-child'), 0);
    });
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });

    await pointAtHighlight(page, 'problm', 'move');
    await popover(page).getByRole('button', { name: 'problem', exact: true }).click();
    await expect(field.locator('div').first()).toHaveText(FIXED);
    // Wait for the cursor to be restored before typing.
    await expect.poll(() => page.evaluate(() => getSelection()?.focusNode?.textContent)).toBe('');
    await page.keyboard.type('Next');
    await expect(field.locator('div').last()).toHaveText('Next');
  });

  test('open from just outside the word, so it is easy to hit', async ({ context }) => {
    const page = await open(context, editor(`<p>${TEXT}</p><p>The end</p>`));
    await page.locator('#editor').focus();
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });
    const box = await page.evaluate(() => {
      const [range] = CSS.highlights.get('localgrammar-spelling') ?? [];
      if (!(range instanceof Range)) return null;
      const { right, bottom } = range.getBoundingClientRect();
      return { right, bottom };
    });
    if (!box) throw new Error('"problm" is not underlined');

    // Below the wave, and past the end of the word.
    await page.mouse.move(box.right + 4, box.bottom + 8);
    await expect(popover(page)).toBeVisible();
    await expect(popover(page)).toContainText('Spelling');
  });

  test('keep formatting inside the word', async ({ context }) => {
    const page = await open(context, editor('There is a pro<b>blm</b> here.'));
    const field = page.locator('#editor');
    await field.focus();
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });

    await pointAtHighlight(page, 'problm');
    await popover(page).getByRole('button', { name: 'problem', exact: true }).click();
    await expect.poll(() => field.innerHTML()).toBe('There is a pro<b>blem</b> here.');
  });

  test('leave the edit to an editor that handles it', async ({ context }) => {
    const page = await open(
      context,
      `${editor(TEXT)}<script>
        window.handled = [];
        document.querySelector('#editor').addEventListener('beforeinput', (event) => {
          const [range] = event.getTargetRanges();
          const { data } = range.startContainer;
          event.preventDefault();
          window.handled.push([
            event.inputType, event.data, data.slice(range.startOffset, range.endOffset),
          ]);
          event.target.textContent = data.replace('problm', 'solution');
        });
      </script>`,
    );
    const field = page.locator('#editor');
    await field.focus();
    await fixSpelling(page);
    await expect
      .poll(() => page.evaluate('window.handled'))
      .toEqual([['insertText', 'problem', 'problm']]);
    await page.waitForTimeout(200);
    await expect(field).toHaveText(TEXT.replace('problm', 'solution'));
  });

  test('that the page blocks do not leave text selected', async ({ context }) => {
    const page = await open(
      context,
      `${editor(TEXT)}<script>
        document.querySelector('#editor').addEventListener('beforeinput', (event) => {
          if (event.data?.length > 1) event.preventDefault();
        });
      </script>`,
    );
    const field = page.locator('#editor');
    await field.focus();
    await moveToEnd(field);
    await fixSpelling(page);
    expect(await page.evaluate(() => getSelection()?.isCollapsed)).toBe(true);

    // The cursor goes back once it is clear that nothing will happen.
    await expect.poll(() => page.evaluate(() => getSelection()?.focusOffset)).toBe(TEXT.length);
    await page.keyboard.type('X');
    await expect(field).toHaveText(`${TEXT}X`);
  });

  test('that the page blocks never let the next key replace the word', async ({ context }) => {
    const page = await open(
      context,
      `${editor(TEXT)}<script>
        document.querySelector('#editor').addEventListener('beforeinput', (event) => {
          if (event.data?.length > 1) event.preventDefault();
        });
      </script>`,
    );
    const field = page.locator('#editor');
    await field.focus();
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });
    await pointAtHighlight(page, 'problm');
    await popover(page).getByRole('button', { name: 'problem', exact: true }).hover();
    await page.mouse.down();
    await Promise.all([page.mouse.up(), page.keyboard.type('X')]);
    await expect(field).toContainText('X');
    expect((await field.innerText()).replace('X', '')).toBe(TEXT);
  });

  test('stay available when a new check finds the same issue', async ({ context }) => {
    const page = await open(context, editor(`<p>${TEXT}</p><p id="b">The end</p>`));
    const field = page.locator('#editor');
    await field.focus();
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });
    await page.locator('#b').evaluate((element) => {
      element.textContent = 'The end is near.';
    });
    // This opens before the check of the new text has finished, and must not be closed by it.
    await pointAtHighlight(page, 'problm', 'click');
    await page.waitForTimeout(700);
    await expect(popover(page)).toBeVisible();
  });

  test('do not take focus back from another field', async ({ context }) => {
    const page = await open(
      context,
      `${editor(`<p>${TEXT}</p><p>The end</p>`)}<input type="search"><script>
        document.querySelector('#editor').addEventListener('input', () => {
          queueMicrotask(() => document.querySelector('input').focus());
        });
      </script>`,
    );
    const field = page.locator('#editor');
    await field.focus();
    await moveToEnd(field);
    await fixSpelling(page);
    await expect(field.locator('p').first()).toHaveText(FIXED);
    await page.waitForTimeout(200);
    await page.keyboard.type('Z');
    await expect(page.locator('input')).toHaveValue('Z');
    await expect(field.locator('p').last()).toHaveText('The end');
  });

  test('wait until the user has finished composing text', async ({ context }) => {
    const page = await open(context, editor(`<p>${TEXT}</p><p>The end</p>`));
    const field = page.locator('#editor');
    await field.focus();
    await moveToEnd(field);
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });

    const client = await context.newCDPSession(page);
    await client.send('Input.imeSetComposition', {
      text: 'にほ',
      selectionStart: 2,
      selectionEnd: 2,
    });
    await expect(field.locator('p').last()).toHaveText('The endにほ');
    await expect.poll(async () => (await highlighted(page)).spelling).toContain('problm');
    await pointAtHighlight(page, 'problm');
    await page.waitForTimeout(500);
    await expect(popover(page)).toBeHidden();

    await client.send('Input.insertText', { text: '日本' });
    await page.mouse.move(600, 500);
    await fixSpelling(page);
    await expect(field.locator('p').first()).toHaveText(FIXED);
    await expect(field.locator('p').last()).toHaveText('The end日本');
  });

  test('remove a repeated word', async ({ context }) => {
    const page = await open(context, editor('I went to the <i>the</i> store.'));
    const field = page.locator('#editor');
    await field.focus();
    await expect.poll(() => highlighted(page)).toEqual({ grammar: ['the the'] });

    await pointAtHighlight(page, 'the the');
    await popover(page).getByRole('button', { name: 'the', exact: true }).click();
    await expect
      .poll(async () => (await field.innerText()).replaceAll('\u00A0', ' '))
      .toBe('I went to the store.');
  });

  test('work in shadow roots, under a strict CSP', async ({ context }) => {
    const page = await open(context, '<div id="host"></div>', {
      'content-security-policy': "default-src 'none'",
    });
    await page.locator('#host').evaluate((host, text) => {
      const field = document.createElement('div');
      field.contentEditable = 'true';
      field.textContent = text;
      host.attachShadow({ mode: 'open' }).append(field);
    }, TEXT);
    const field = page.locator('#host div');
    await field.focus();
    await expect.poll(() => highlighted(page)).toEqual({ spelling: ['problm'] });

    await pointAtHighlight(page, 'problm');
    await popover(page).getByRole('button', { name: 'problem', exact: true }).click();
    await expect(field).toHaveText(FIXED);
  });

  test('work in frames that are editable as a whole', async ({ context }) => {
    const page = await open(context, '<iframe srcdoc="<p>There is a problm here.</p>"></iframe>');
    const frame = page.frames()[1];
    if (!frame) throw new Error('The frame did not load');
    await frame.evaluate(() => {
      document.designMode = 'on';
    });
    await page.locator('iframe').click({ position: { x: 100, y: 60 } });
    await page.keyboard.type(' ');
    await expect
      .poll(() =>
        frame.evaluate(() => Array.from(CSS.highlights.get('localgrammar-spelling') ?? [], String)),
      )
      .toEqual(['problm']);

    const box = await page.locator('iframe').boundingBox();
    const word = await frame.evaluate(() => {
      const [range] = CSS.highlights.get('localgrammar-spelling') ?? [];
      const rect = range instanceof Range ? range.getBoundingClientRect() : new DOMRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    if (!box) throw new Error('The frame is not visible');
    // The frame has a 2px border.
    await page.mouse.move(box.x + 2 + word.x, box.y + 2 + word.y);
    await frame
      .locator('localgrammar-overlay .popover')
      .getByRole('button', { name: 'problem', exact: true })
      .click();
    await expect(frame.locator('body')).toContainText('problem');
  });
});
