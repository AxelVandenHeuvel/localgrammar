import { LocalLinter } from 'harper.js';
import { binary } from 'harper.js/binary';
import { beforeAll, describe, expect, it } from 'vitest';

import { HarperChecker, categoryForKind } from '../../src/engine/harper-checker';
import type { Issue } from '../../src/engine/types';

let checker: HarperChecker;

beforeAll(async () => {
  const linter = new LocalLinter({ binary });
  await linter.setup();
  checker = new HarperChecker(linter);
});

function issueAt(text: string, issues: Issue[], word: string): Issue {
  const start = text.indexOf(word);
  const issue = issues.find((candidate) => candidate.start === start);
  if (!issue) throw new Error(`No issue found at "${word}"`);
  return issue;
}

describe('HarperChecker', () => {
  it('reports nothing for correct text', async () => {
    expect(await checker.check('This sentence is perfectly fine.')).toEqual([]);
  });

  it('reports a misspelling with the correct span, category, and fixes', async () => {
    const text = 'There is a problm here.';
    const issues = await checker.check(text);
    const issue = issueAt(text, issues, 'problm');

    expect(text.slice(issue.start, issue.end)).toBe('problm');
    expect(issue.category).toBe('spelling');
    expect(issue.rule).toBe('Spelling');
    expect(issue.message).not.toBe('');
    expect(issue.fixes[0]).toEqual({ kind: 'replace', text: 'problem' });
  });

  it('reports grammar issues', async () => {
    const text = 'I went to the the store.';
    const issue = issueAt(text, await checker.check(text), 'the the');

    expect(issue.category).toBe('grammar');
    expect(issue.fixes).toContainEqual({ kind: 'replace', text: 'the' });
  });

  it('never returns duplicate fixes', async () => {
    const text = 'Their is a cat on the roof.';
    for (const issue of await checker.check(text)) {
      const keys = issue.fixes.map((fix) => JSON.stringify(fix));
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it('uses UTF-16 offsets, so spans stay correct after emoji and accents', async () => {
    const text = 'Café 😀🎉 is nice, but the problm is here.';
    const issue = issueAt(text, await checker.check(text), 'problm');

    expect(text.slice(issue.start, issue.end)).toBe('problm');
  });
});

describe('categoryForKind', () => {
  it('maps known kinds and falls back to grammar', () => {
    expect(categoryForKind('Typo')).toBe('spelling');
    expect(categoryForKind('Redundancy')).toBe('style');
    expect(categoryForKind('SomeFutureKind')).toBe('grammar');
  });
});
