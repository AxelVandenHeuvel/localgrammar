import { describe, expect, it } from 'vitest';

import { ParagraphChecker, splitParagraphs } from '../../src/engine/paragraph-checker';
import type { Checker, Issue } from '../../src/engine/types';

/** Reports every "bad" and records what it was asked to check. */
class FakeChecker implements Checker {
  readonly calls: string[] = [];
  failing = false;

  check(text: string): Promise<Issue[]> {
    this.calls.push(text);
    if (this.failing) return Promise.reject(new Error('Engine failed'));
    return Promise.resolve(
      Array.from(text.matchAll(/bad/g), ({ index }) => ({
        start: index,
        end: index + 3,
        category: 'spelling',
        rule: 'Spelling',
        message: '',
        fixes: [],
      })),
    );
  }
}

describe('splitParagraphs', () => {
  it('splits at blank lines, including ones with spaces, and keeps offsets', () => {
    const text = 'One.\n\nTwo\nlines.\n \t\n\n\nThree.';
    const paragraphs = splitParagraphs(text);

    expect(paragraphs.map((paragraph) => paragraph.text.trim())).toEqual([
      'One.',
      'Two\nlines.',
      'Three.',
    ]);
    for (const { start, text: paragraph } of paragraphs) {
      expect(text.slice(start, start + paragraph.length)).toBe(paragraph);
    }
  });

  it('returns nothing for blank text', () => {
    expect(splitParagraphs('')).toEqual([]);
    expect(splitParagraphs(' \n\n ')).toEqual([]);
  });
});

describe('ParagraphChecker', () => {
  it('reports offsets in the full text, also for repeated paragraphs', async () => {
    const inner = new FakeChecker();
    const text = 'A bad one.\n\nFine.\n\nA bad one.';
    const issues = await new ParagraphChecker(inner).check(text);

    expect(issues.map((issue) => issue.start)).toEqual([2, text.lastIndexOf('bad')]);
    expect(inner.calls).toEqual(['A bad one.', 'Fine.']);
  });

  it('only checks paragraphs that changed', async () => {
    const inner = new FakeChecker();
    const checker = new ParagraphChecker(inner);
    await checker.check('First.\n\nSecond.');
    inner.calls.length = 0;

    const issues = await checker.check('First.\n\nSecond is bad.');
    expect(inner.calls).toEqual(['Second is bad.']);
    expect(issues).toHaveLength(1);
  });

  it('retries after a failure', async () => {
    const inner = new FakeChecker();
    const checker = new ParagraphChecker(inner);
    inner.failing = true;
    await expect(checker.check('A bad one.')).rejects.toThrow('Engine failed');

    inner.failing = false;
    expect(await checker.check('A bad one.')).toHaveLength(1);
  });
});
