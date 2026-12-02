import type { Locator, Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { highlighted, marks, open, setAutoFix } from './page';

const TEXTAREA = '<textarea style="width: 400px; height: 100px"></textarea>';
const EDITABLE = '<div contenteditable style="width: 400px; height: 100px"></div>';

/** Longer than it takes to check text, so anything that was going to happen has happened. */
const SETTLE = 800;

async function openField(page: Promise<Page>, selector: string): Promise<[Page, Locator]> {
  const opened = await page;
  const field = opened.locator(selector);
  await field.click();
  return [opened, field];
}

const fixedMarks = (page: Page) => page.locator('localgrammar-overlay .fixed:visible');

test.describe('in a textarea', () => {
  test('fixes a misspelling once the word is finished, and keeps the caret', async ({
    context,
  }) => {
    await setAutoFix(context, { spelling: 'best-guess' });
    const [page, field] = await openField(open(context, TEXTAREA), 'textarea');

    await page.keyboard.type('There is a problm ');
    await expect(field).toHaveValue('There is a problem ');
    // The fixed word is marked for a moment, so the change does not go unnoticed.
    await expect(fixedMarks(page)).toHaveCount(1);
    await expect(fixedMarks(page)).toHaveCount(0);

    await page.keyboard.type('here.');
    await expect(field).toHaveValue('There is a problem here.');
  });

  test('fixes misspellings while the user keeps typing', async ({ context }) => {
    await setAutoFix(context, { spelling: 'best-guess' });
    const [page, field] = await openField(open(context, TEXTAREA), 'textarea');

    // Pauses between keys give each check time to finish while the user is still typing.
    await page.keyboard.type('A problm and teh rest.', { delay: 180 });
    await expect(field).toHaveValue('A problem and the rest.');
  });

  test('leaves the word being typed alone', async ({ context }) => {
    await setAutoFix(context, { spelling: 'best-guess' });
    const [page, field] = await openField(open(context, TEXTAREA), 'textarea');

    await page.keyboard.type('There is a problm');
    await expect(marks(page)).toHaveCount(1);
    await page.waitForTimeout(SETTLE);
    await expect(field).toHaveValue('There is a problm');
  });

  test('fixes nothing when auto-fix is off', async ({ context }) => {
    const [page, field] = await openField(open(context, TEXTAREA), 'textarea');

    await page.keyboard.type('There is a problm here.');
    await expect(marks(page)).toHaveCount(1);
    await page.waitForTimeout(SETTLE);
    await expect(field).toHaveValue('There is a problm here.');
  });

  test('fixes only issues with one suggestion when certain', async ({ context }) => {
    await setAutoFix(context, { spelling: 'certain' });
    const [page, field] = await openField(open(context, TEXTAREA), 'textarea');

    // "Teh" has one suggestion, while "problm" has several.
    await page.keyboard.type('Teh cat had a problm today.');
    await expect(field).toHaveValue('The cat had a problm today.');
    await page.waitForTimeout(SETTLE);
    await expect(field).toHaveValue('The cat had a problm today.');
    await expect(marks(page)).toHaveCount(1);
  });

  test('fixes contractions typed with a space instead of an apostrophe', async ({ context }) => {
    await setAutoFix(context, { spelling: 'certain' });
    const [page, field] = await openField(open(context, TEXTAREA), 'textarea');

    await page.keyboard.type('I m sure I don t know.');
    await expect(field).toHaveValue("I'm sure I don't know.");
  });

  test('fixes a lowercase "i m" in one step', async ({ context }) => {
    await setAutoFix(context, { spelling: 'best-guess', grammar: 'best-guess' });
    const [page, field] = await openField(open(context, TEXTAREA), 'textarea');

    await page.keyboard.type('i m working on this. ');
    await expect(field).toHaveValue("I'm working on this. ");
    // One fix, so one undo brings back exactly what was typed.
    await page.keyboard.press('ControlOrMeta+z');
    await expect(field).toHaveValue('i m working on this. ');
  });

  test('fixes grammar once the sentence is finished', async ({ context }) => {
    await setAutoFix(context, { grammar: 'best-guess' });
    const [page, field] = await openField(open(context, TEXTAREA), 'textarea');

    await page.keyboard.type('I went to the the store');
    await expect(marks(page)).toHaveCount(1);
    await page.waitForTimeout(SETTLE);
    await expect(field).toHaveValue('I went to the the store');

    await page.keyboard.type('. Then');
    await expect(field).toHaveValue('I went to the store. Then');
  });

  test('only fixes the categories that are turned on', async ({ context }) => {
    await setAutoFix(context, { grammar: 'best-guess' });
    const [page, field] = await openField(open(context, TEXTAREA), 'textarea');

    await page.keyboard.type('I has a problm. ');
    await expect(field).toHaveValue('I have a problm. ');
    await page.waitForTimeout(SETTLE);
    await expect(field).toHaveValue('I have a problm. ');
  });

  test('never applies a fix again after the user undoes it', async ({ context }) => {
    await setAutoFix(context, { spelling: 'best-guess' });
    const [page, field] = await openField(open(context, TEXTAREA), 'textarea');

    await page.keyboard.type('There is a problm ');
    await expect(field).toHaveValue('There is a problem ');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(field).toHaveValue('There is a problm ');

    await page.waitForTimeout(SETTLE);
    await expect(field).toHaveValue('There is a problm ');
    // It is still underlined, so the user can fix it another way.
    await expect(marks(page)).toHaveCount(1);
  });

  test('picks up a new setting in a page that is already open', async ({ context }) => {
    const [page, field] = await openField(open(context, TEXTAREA), 'textarea');
    await page.keyboard.type('There is a problm ');
    await expect(marks(page)).toHaveCount(1);

    await setAutoFix(context, { spelling: 'best-guess' });
    await expect(field).toHaveValue('There is a problem ');
  });

  test('never fixes a field that does not have focus', async ({ context }) => {
    const [page, field] = await openField(
      open(context, `${TEXTAREA}<input id="other">`),
      'textarea',
    );
    await page.keyboard.type('There is a problm ');
    await expect(marks(page)).toHaveCount(1);
    await page.locator('#other').click();

    await setAutoFix(context, { spelling: 'best-guess' });
    await page.waitForTimeout(SETTLE);
    await expect(field).toHaveValue('There is a problm ');
    await expect(page.locator('#other')).toBeFocused();
  });
});

test.describe('in rich text', () => {
  test('fixes a misspelling and marks the fixed word', async ({ context }) => {
    await setAutoFix(context, { spelling: 'best-guess' });
    const [page, field] = await openField(open(context, EDITABLE), '[contenteditable]');

    await page.keyboard.type('There is a problm ');
    await expect(field).toHaveText('There is a problem ');
    await expect.poll(async () => (await highlighted(page)).fixed).toEqual(['problem']);
    await expect.poll(async () => (await highlighted(page)).fixed).toBeUndefined();

    await page.keyboard.type('here.');
    await expect(field).toHaveText('There is a problem here.');
  });

  test('never applies a fix again after the user undoes it', async ({ context }) => {
    await setAutoFix(context, { spelling: 'best-guess' });
    const [page, field] = await openField(open(context, EDITABLE), '[contenteditable]');

    await page.keyboard.type('There is a problm ');
    await expect(field).toHaveText('There is a problem ');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(field).toHaveText('There is a problm ');

    await page.waitForTimeout(SETTLE);
    await expect(field).toHaveText('There is a problm ');
    // It is still underlined, so the user can fix it another way.
    await expect.poll(async () => (await highlighted(page)).spelling).toEqual(['problm']);
  });
});

test('tries a fix that the page refuses only once', async ({ context }) => {
  await setAutoFix(context, { spelling: 'best-guess' });
  const refusing = `${EDITABLE}<script>
    window.refused = 0;
    document.querySelector('[contenteditable]').addEventListener('beforeinput', (event) => {
      if (event.isTrusted) return;
      window.refused++;
      event.preventDefault();
    });
  </script>`;
  const [page, field] = await openField(open(context, refusing), '[contenteditable]');

  await page.keyboard.type('There is a problm ');
  await expect.poll(() => page.evaluate('window.refused')).toBe(1);
  await page.waitForTimeout(SETTLE);
  expect(await page.evaluate('window.refused')).toBe(1);
  await page.keyboard.type('here.');
  await expect(field).toHaveText('There is a problm here.');
});

test('the popup stores the choice for each category', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  const choices = (category: string) => page.getByRole('radiogroup', { name: category });

  for (const category of ['Spelling', 'Grammar', 'Style']) {
    await expect(choices(category).getByRole('radio', { name: 'Off' })).toBeChecked();
  }
  await choices('Spelling').getByText('Best guess').click();
  await choices('Grammar').getByText('Certain').click();

  await page.reload();
  await expect(choices('Spelling').getByRole('radio', { name: 'Best guess' })).toBeChecked();
  await expect(choices('Grammar').getByRole('radio', { name: 'Certain' })).toBeChecked();
  await expect(choices('Style').getByRole('radio', { name: 'Off' })).toBeChecked();
});
