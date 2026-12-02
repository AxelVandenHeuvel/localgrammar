import { describe, expect, it } from 'vitest';

import { rebaseIssues, reuseIssues } from '../../src/engine/rebase';
import type { Issue } from '../../src/engine/types';

/** Rebases an issue on `word` and returns the text it covers afterwards. */
function rebase(before: string, after: string, word = 'problm'): string | undefined {
  const start = before.indexOf(word);
  const issue: Issue = {
    start,
    end: start + word.length,
    category: 'spelling',
    rule: 'Spelling',
    message: '',
    fixes: [],
  };
  const [rebased] = rebaseIssues([issue], before, after);
  return rebased && after.slice(rebased.start, rebased.end);
}

describe('rebaseIssues', () => {
  it.each([
    ['unchanged text', 'A problm here.', 'A problm here.'],
    ['an insertion before', 'A problm here.', 'Such a big problm here.'],
    ['a deletion before', 'What a problm here.', 'A problm here.'],
    ['an insertion after', 'A problm here.', 'A problm right here.'],
    ['a space typed right after', 'A problm', 'A problm '],
    ['punctuation typed right before', 'A problm', 'A "problm'],
  ])('keeps an issue after %s', (_name, before, after) => {
    expect(rebase(before, after)).toBe('problm');
  });

  it.each([
    ['its text is edited', 'A problm here.', 'A problem here.'],
    ['its text is deleted', 'A problm here.', 'A here.'],
    ['its word is extended at the end', 'A problm', 'A problms'],
    ['its word is extended at the start', 'A problm', 'A xproblm'],
    ['everything is replaced', 'A problm', ''],
  ])('drops an issue when %s', (_name, before, after) => {
    expect(rebase(before, after)).toBeUndefined();
  });
});

describe('reuseIssues', () => {
  it('keeps the objects of unchanged issues only', () => {
    const issue = (start: number): Issue => ({
      start,
      end: start + 3,
      category: 'spelling',
      rule: 'Spelling',
      message: '',
      fixes: [{ kind: 'replace', text: 'fix' }],
    });
    const kept = issue(0);
    const result = reuseIssues([kept, issue(5)], [issue(0), issue(9)]);

    expect(result[0]).toBe(kept);
    expect(result).toEqual([issue(0), issue(9)]);
  });
});
