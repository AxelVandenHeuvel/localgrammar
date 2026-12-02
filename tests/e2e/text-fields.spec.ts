import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { marks, open, popover } from './page';

const TEXT = 'There is a problm here.';

/** Moves the pointer over, or clicks, the middle of the first underlined text. */
async function pointAtMark(page: Page, action: 'move' | 'click' = 'move'): Promise<void> {
  const box = await marks(page).first().boundingBox();
  if (!box) throw new Error('No underline is visible');
  await page.mouse[action](box.x + box.width / 2, box.y + box.height / 2);
}

/** The field text between the two ends of each underline, according to the browser itself. */
async function underlinedText(page: Page): Promise<string[]> {
  const boxes = await Promise.all((await marks(page).all()).map((mark) => mark.boundingBox()));
  return page.evaluate(
    (boxes) =>
      boxes.map((box) => {
        if (!box) return '';
        const y = box.y + box.height / 2;
        const start = document.caretPositionFromPoint(box.x + 0.5, y);
        const end = document.caretPositionFromPoint(box.x + box.width - 0.5, y);
        const field = start?.offsetNode;
        const isField = field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement;
        return isField ? field.value.slice(start?.offset, end?.offset) : '';
      }),
    boxes,
  );
}

test.describe('underlines', () => {
  const layouts: Record<string, string> = {
    'a plain textarea': `<textarea style="width: 400px; height: 100px">${TEXT}</textarea>`,
    'a styled textarea': `<textarea style="box-sizing: border-box; width: 333.3px; height: 160px;
      padding: 13px 21px 8px 17px; border: 5px solid gray; font: italic 600 19px/1.8 Georgia, serif;
      letter-spacing: 0.7px; word-spacing: 3px; text-indent: 20px; tab-size: 3"
      >\tSome words before it wrap onto a second line. ${TEXT}</textarea>`,
    'a content-box textarea with a scrollbar': `<style>::-webkit-scrollbar { width: 15px }</style>
      <textarea style="width: 251.5px; height: 70px; padding: 9px; overflow-y: scroll"
      >Some words before it wrap onto another line. ${TEXT}</textarea>`,
    'a centered textarea': `<textarea style="width: 300px; height: 90px; text-align: center"
      >First line\n${TEXT}</textarea>`,
    'an uppercase textarea': `<textarea style="width: 400px; text-transform: uppercase"
      >${TEXT}</textarea>`,
    'a textarea without wrapping': `<textarea wrap="off" style="width: 400px">${TEXT}</textarea>`,
    'a scaled textarea': `<div style="transform: scale(1.5); transform-origin: 0 0">
      <textarea style="width: 300px; height: 80px; border-width: 4px">${TEXT}</textarea></div>`,
    'a zoomed textarea': `<div style="zoom: 1.25">
      <textarea style="width: 300px; height: 80px">${TEXT}</textarea></div>`,
    'a tall input': `<input value="${TEXT}" style="width: 350px; height: 60px; padding: 0 18px;
      border: 3px solid; font: 17px Verdana, sans-serif">`,
    'a border-box input with uneven padding': `<input value="${TEXT}" style="box-sizing: border-box;
      width: 380.5px; height: 48px; padding: 4px 10px 12px 40px; border: 2px solid">`,
    'a right-to-left textarea with a scrollbar': `<style>::-webkit-scrollbar { width: 15px }</style>
      <textarea dir="rtl" style="width: 300px; height: 80px; overflow-y: scroll">${TEXT}</textarea>`,
    'a centered input': `<input value="${TEXT}" style="width: 400px; text-align: center">`,
    'a textarea under hostile page styles': `<style>
      * { margin: 7px !important; font-size: 30px !important; transform: none !important }
      localgrammar-overlay, div { display: none !important; opacity: 0 !important }</style>
      <textarea style="width: 600px; height: 120px">${TEXT}</textarea>`,
  };

  for (const [name, html] of Object.entries(layouts)) {
    test(`line up with the text in ${name}`, async ({ context }) => {
      const page = await open(context, html);
      await page.locator('textarea, input').focus();

      await expect(marks(page)).toHaveCount(1);
      await expect(marks(page)).toHaveAttribute('data-category', 'spelling');
      expect(await underlinedText(page)).toEqual(['problm']);
    });
  }

  test('follow scrolling, and hide when scrolled out of view', async ({ context }) => {
    const filler = 'This is a fine line.\n'.repeat(20);
    const page = await open(
      context,
      `<textarea style="width: 400px; height: 100px">${filler}${TEXT}\n${filler}</textarea>
      <div style="height: 3000px"></div>`,
    );
    const field = page.locator('textarea');
    await field.focus();
    await field.evaluate((element) => {
      element.scrollTop = element.scrollHeight / 2 - 50;
    });
    await expect(marks(page)).toHaveCount(1);
    expect(await underlinedText(page)).toEqual(['problm']);

    await page.evaluate(() => {
      window.scrollTo(0, 30);
    });
    await expect.poll(() => underlinedText(page)).toEqual(['problm']);

    await field.evaluate((element) => {
      element.scrollTop = 0;
    });
    await expect(marks(page)).toHaveCount(0);
  });

  test('follow an input that scrolls sideways', async ({ context }) => {
    const page = await open(
      context,
      `<input value="Quite a few words come first. ${TEXT}" style="width: 150px; padding: 0 20px">`,
    );
    const field = page.locator('input');
    await field.focus();
    await field.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
    });
    await expect(marks(page)).toHaveCount(1);
    expect(await underlinedText(page)).toEqual(['problm']);

    await field.evaluate((element) => {
      element.scrollLeft = 0;
    });
    await expect(marks(page)).toHaveCount(0);
  });

  test('hide behind page content that covers the text', async ({ context }) => {
    const page = await open(
      context,
      `<textarea style="width: 400px; height: 100px">${TEXT}</textarea>
      <div id="menu" hidden style="position: fixed; inset: 0; background: white"></div>`,
    );
    await page.locator('textarea').focus();
    await expect(marks(page)).toHaveCount(1);

    await page.locator('#menu').evaluate((menu: HTMLElement) => {
      menu.hidden = false;
    });
    await expect(marks(page)).toHaveCount(0);
  });

  test('follow a field that moves or resizes without any event', async ({ context }) => {
    const page = await open(
      context,
      `<textarea style="width: 400px; height: 100px">Some more words. ${TEXT}</textarea>`,
    );
    const field = page.locator('textarea');
    await field.focus();
    await expect(marks(page)).toHaveCount(1);

    await field.evaluate((element) => {
      element.style.width = '150px';
      element.style.marginTop = '80px';
    });
    await expect.poll(() => underlinedText(page)).toEqual(['problm']);
  });

  test('leave the word being typed alone until the user pauses', async ({ context }) => {
    const page = await open(context, '<textarea style="width: 400px">One sentance.</textarea>');
    await page.locator('textarea').focus();
    await page.keyboard.press('ControlOrMeta+ArrowDown');
    // The engine is running once this appears, so the next check is fast.
    await expect(marks(page)).toHaveCount(1);

    await page.keyboard.type(' There is a problm');
    await page.waitForTimeout(600);
    expect(await marks(page).count()).toBe(1);

    await page.keyboard.type(' ');
    await expect(marks(page)).toHaveCount(2);
  });

  test('clear when the page empties the field', async ({ context }) => {
    const page = await open(context, `<textarea style="width: 400px">${TEXT}</textarea>`);
    const field = page.locator('textarea');
    await field.focus();
    await expect(marks(page)).toHaveCount(1);

    await field.evaluate((element: HTMLTextAreaElement) => {
      element.value = '';
    });
    await expect(page.locator('localgrammar-overlay')).toHaveCount(0);
  });

  test('replace native spellcheck only while the field is checked', async ({ context }) => {
    const page = await open(
      context,
      `<textarea id="a" style="width: 400px">${TEXT}</textarea><textarea id="b"></textarea>`,
    );
    await page.locator('#a').focus();
    await expect(page.locator('#a')).toHaveAttribute('spellcheck', 'false');

    await page.locator('#b').focus();
    await expect(page.locator('#a')).not.toHaveAttribute('spellcheck');
  });
});

test.describe('fields', () => {
  const skipped: Record<string, string> = {
    'password inputs': `<input type="password" value="${TEXT}">`,
    'email inputs': `<input type="email" value="${TEXT}">`,
    'personal details': `<input autocomplete="shipping street-address" value="${TEXT}">`,
    'read-only fields': `<textarea readonly>${TEXT}</textarea>`,
    'fields that opt out of spellcheck': `<textarea spellcheck="false">${TEXT}</textarea>`,
    'code editors': `<div class="monaco-editor"><textarea>${TEXT}</textarea></div>`,
  };

  for (const [name, html] of Object.entries(skipped)) {
    test(`skips ${name}`, async ({ context }) => {
      // The second field proves that checking works on the page.
      const page = await open(
        context,
        `${html}<textarea id="checked" style="width: 400px">${TEXT}</textarea>`,
      );
      await page.locator('input, textarea').first().focus();
      await page.waitForTimeout(1000);
      await expect(page.locator('localgrammar-overlay')).toHaveCount(0);

      await page.locator('#checked').focus();
      await expect(marks(page)).toHaveCount(1);
    });
  }

  test('skips a password that is shown as text', async ({ context }) => {
    const page = await open(
      context,
      `<input type="password" value="${TEXT}" style="width: 400px">`,
    );
    const field = page.locator('input');
    await field.focus();
    await field.evaluate((element: HTMLInputElement) => {
      element.type = 'text';
    });
    await page.keyboard.type(' Another problm here.');
    await page.waitForTimeout(1500);
    await expect(page.locator('localgrammar-overlay')).toHaveCount(0);
  });

  test('checks fields in shadow roots and iframes', async ({ context }) => {
    const page = await open(
      context,
      `<div id="host"></div><iframe srcdoc='<textarea style="width: 250px">${TEXT}</textarea>'></iframe>`,
    );
    await page.locator('#host').evaluate((host, text) => {
      host.attachShadow({ mode: 'open' }).innerHTML =
        `<textarea style="width: 400px">${text}</textarea>`;
    }, TEXT);

    await page.locator('#host textarea').focus();
    await expect(marks(page)).toHaveCount(1);

    const frame = page.frameLocator('iframe');
    await frame.locator('textarea').focus();
    await expect(frame.locator('localgrammar-overlay .mark:visible')).toHaveCount(1);
  });
});

test.describe('popover', () => {
  test('opens on hover, fixes with one click, and supports undo', async ({ context }) => {
    const page = await open(
      context,
      `<textarea style="width: 400px; height: 100px">${TEXT}</textarea>
      <script>
        window.inputs = 0;
        document.querySelector('textarea').addEventListener('input', () => window.inputs++);
      </script>`,
    );
    const field = page.locator('textarea');
    await field.focus();
    await field.evaluate((element: HTMLTextAreaElement) => {
      element.setSelectionRange(element.value.length, element.value.length);
    });
    await expect(marks(page)).toHaveCount(1);

    await pointAtMark(page);
    await expect(popover(page)).toBeVisible();
    await expect(popover(page)).toContainText('Spelling');
    // The fixes come first, ahead of the explanation and "Ignore".
    await expect(popover(page).getByRole('button').first()).toHaveText('problem');
    await expect(popover(page).getByRole('button').last()).toHaveText('Ignore');

    await popover(page).getByRole('button', { name: 'problem', exact: true }).click();
    const fixed = TEXT.replace('problm', 'problem');
    await expect(field).toHaveValue(fixed);
    await expect(field).toBeFocused();
    await expect(popover(page)).toBeHidden();
    await expect(marks(page)).toHaveCount(0);
    expect(await page.evaluate('window.inputs')).toBe(1);
    expect(await field.evaluate((element: HTMLTextAreaElement) => element.selectionStart)).toBe(
      fixed.length,
    );

    await page.keyboard.press('ControlOrMeta+z');
    await expect(field).toHaveValue(TEXT);
    await expect(marks(page)).toHaveCount(1);
  });

  test('opens from just outside the word, so it is easy to hit', async ({ context }) => {
    const page = await open(
      context,
      `<textarea style="width: 400px; height: 100px">${TEXT}</textarea>`,
    );
    await page.locator('textarea').focus();
    await expect(marks(page)).toHaveCount(1);
    const box = await marks(page).first().boundingBox();
    if (!box) throw new Error('No underline is visible');

    // Below the wave, and past the end of the word.
    await page.mouse.move(box.x + box.width + 4, box.y + box.height + 8);
    await expect(popover(page)).toBeVisible();
  });

  test('works in inputs and closes when the pointer leaves', async ({ context }) => {
    const page = await open(context, `<input value="${TEXT}" style="width: 400px">`);
    await page.locator('input').focus();
    await expect(marks(page)).toHaveCount(1);

    await pointAtMark(page);
    await expect(popover(page)).toBeVisible();
    await page.mouse.move(600, 500);
    await expect(popover(page)).toBeHidden();

    await pointAtMark(page, 'click');
    await popover(page).getByRole('button', { name: 'problem', exact: true }).click();
    await expect(page.locator('input')).toHaveValue(TEXT.replace('problm', 'problem'));
  });

  test('ignores an issue everywhere on the page', async ({ context }) => {
    const page = await open(
      context,
      `<textarea style="width: 400px; height: 100px">${TEXT} Another problm too.</textarea>`,
    );
    await page.locator('textarea').focus();
    await expect(marks(page)).toHaveCount(2);

    await pointAtMark(page);
    await popover(page).getByRole('button', { name: 'Ignore' }).click();
    await expect(marks(page)).toHaveCount(0);
  });

  test('does not leave text selected when the page blocks a fix', async ({ context }) => {
    const page = await open(
      context,
      `<textarea style="width: 400px; height: 100px">${TEXT}</textarea><script>
        const field = document.querySelector('textarea');
        field.setSelectionRange(field.value.length, field.value.length);
        field.addEventListener('beforeinput', (event) => {
          if (event.data?.length > 1) event.preventDefault();
        });
      </script>`,
    );
    await page.locator('textarea').focus();
    await expect(marks(page)).toHaveCount(1);
    await pointAtMark(page);
    await popover(page).getByRole('button', { name: 'problem', exact: true }).click();
    await page.keyboard.type('X');
    await expect(page.locator('textarea')).toHaveValue(`${TEXT}X`);
  });

  test('skips fields that mask their text', async ({ context }) => {
    const page = await open(
      context,
      `<input value="${TEXT}" style="width: 400px; -webkit-text-security: disc">
      <textarea style="width: 400px">${TEXT}</textarea>`,
    );
    await page.locator('input').focus();
    await page.waitForTimeout(1000);
    await expect(page.locator('localgrammar-overlay')).toHaveCount(0);

    await page.locator('textarea').focus();
    await expect(marks(page)).toHaveCount(1);
  });

  test('works inside a modal dialog without closing it', async ({ context }) => {
    const page = await open(
      context,
      `<dialog><textarea style="width: 400px; height: 60px">${TEXT}</textarea></dialog>
      <script>
        document.querySelector('dialog').showModal();
        window.outsideClicks = 0;
        document.addEventListener('click', () => window.outsideClicks++);
      </script>`,
    );
    await page.locator('textarea').focus();
    await expect(marks(page)).toHaveCount(1);

    await pointAtMark(page);
    await expect(popover(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popover(page)).toBeHidden();
    await expect(page.locator('dialog')).toHaveAttribute('open');

    await page.mouse.move(5, 5);
    await pointAtMark(page);
    await popover(page).getByRole('button', { name: 'problem', exact: true }).click();
    await expect(page.locator('textarea')).toHaveValue(TEXT.replace('problm', 'problem'));
    expect(await page.evaluate('window.outsideClicks')).toBe(0);
  });

  test('stays inside the viewport', async ({ context }) => {
    const page = await open(
      context,
      `<textarea style="position: fixed; right: 0; bottom: 0; width: 170px; height: 30px"
        >${TEXT}</textarea>`,
    );
    await page.locator('textarea').focus();
    await expect(marks(page)).toHaveCount(1);
    await pointAtMark(page);
    await expect(popover(page)).toBeVisible();

    const box = await popover(page).boundingBox();
    const viewport = page.viewportSize();
    if (!box || !viewport) throw new Error('The popover is not visible');
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  });
});

test('works under a strict CSP and makes no network requests', async ({ context }) => {
  const page = await open(context, `<textarea cols="60">${TEXT}</textarea>`, {
    'content-security-policy': "default-src 'none'",
  });
  const external: string[] = [];
  context.on('request', (request) => {
    if (!request.url().startsWith('chrome-extension:')) external.push(request.url());
  });

  await page.locator('textarea').focus();
  await expect(marks(page)).toHaveCount(1);
  expect(await underlinedText(page)).toEqual(['problm']);
  await pointAtMark(page);
  await expect(popover(page)).toHaveCSS('border-radius', '10px');
  expect(external).toEqual([]);
});
