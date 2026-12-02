import { describe, expect, it } from 'vitest';

import { chooseAutoFix, isFinished, sentenceAround } from '../../src/content/auto-fix';
import type { Fix, Issue, IssueCategory } from '../../src/engine/types';

function issueFor(
  text: string,
  word: string,
  category: IssueCategory = 'spelling',
  fixes: Fix[] = [],
): Issue {
  const start = text.indexOf(word);
  return { start, end: start + word.length, category, rule: 'Test', message: '', fixes };
}

const problem: Fix = { kind: 'replace', text: 'problem' };
const probe: Fix = { kind: 'replace', text: 'probe' };
const always = () => true;

describe('chooseAutoFix', () => {
  const certain = issueFor('a problm', 'problm', 'spelling', [problem]);
  const unsure = issueFor('a problm', 'problm', 'spelling', [problem, probe]);

  it('never fixes when off', () => {
    expect(chooseAutoFix(certain, 'off', always)).toBeUndefined();
  });

  it('fixes only issues with one fix when certain', () => {
    expect(chooseAutoFix(certain, 'certain', always)).toBe(problem);
    expect(chooseAutoFix(unsure, 'certain', always)).toBeUndefined();
  });

  it('uses the first fix as the best guess', () => {
    expect(chooseAutoFix(unsure, 'best-guess', always)).toBe(problem);
  });

  it('skips fixes that the field cannot apply', () => {
    const allowsProbe = (fix: Fix) => fix === probe;
    expect(chooseAutoFix(unsure, 'best-guess', allowsProbe)).toBe(probe);
    expect(chooseAutoFix(certain, 'certain', () => false)).toBeUndefined();
  });

  it('never fixes an issue without fixes', () => {
    const none = issueFor('a problm', 'problm');
    expect(chooseAutoFix(none, 'best-guess', always)).toBeUndefined();
    expect(chooseAutoFix(none, 'certain', always)).toBeUndefined();
  });
});

describe('sentenceAround', () => {
  it('finds a sentence between two others', () => {
    const text = 'First one. I has a dog. Last one.';
    expect(sentenceAround(text, text.indexOf('has'), text.indexOf('has') + 3)).toEqual({
      start: 'First one.'.length,
      end: 'First one. I has a dog.'.length,
    });
  });

  it('includes closing quotes and brackets', () => {
    const text = 'He said "I has a dog." Then left.';
    const sentence = sentenceAround(text, text.indexOf('has'), text.indexOf('has') + 3);
    expect(sentence?.end).toBe('He said "I has a dog."'.length);
  });

  it('ends a sentence at a line break', () => {
    const text = 'I has a dog\nNext line';
    expect(sentenceAround(text, 2, 5)).toEqual({ start: 0, end: 'I has a dog'.length });
  });

  it('ends a sentence at the end of the text after punctuation', () => {
    expect(sentenceAround('I has a dog!', 2, 5)).toEqual({ start: 0, end: 12 });
  });

  it('does not end a sentence at a dot inside a word', () => {
    expect(sentenceAround('I has example.com open', 2, 5)).toBeNull();
  });

  it('returns null for a sentence that has not ended', () => {
    expect(sentenceAround('Done. I has a dog', 8, 11)).toBeNull();
  });
});

describe('isFinished', () => {
  describe('a misspelling', () => {
    const text = 'a problm here';
    const issue = issueFor(text, 'problm');

    it('is unfinished while the cursor touches it', () => {
      expect(isFinished(issue, text, issue.start)).toBe(false);
      expect(isFinished(issue, text, issue.start + 2)).toBe(false);
      expect(isFinished(issue, text, issue.end)).toBe(false);
    });

    it('is finished once the cursor has left it', () => {
      expect(isFinished(issue, text, issue.end + 1)).toBe(true);
      expect(isFinished(issue, text, issue.start - 1)).toBe(true);
    });
  });

  describe('a grammar issue', () => {
    it('is unfinished while its sentence goes on', () => {
      const text = 'I went to the the store';
      const issue = issueFor(text, 'the the', 'grammar');
      expect(isFinished(issue, text, text.length)).toBe(false);
      expect(isFinished(issue, text, 0)).toBe(false);
    });

    it('is unfinished right after its sentence ends, which may still go on', () => {
      const text = 'I went to the the store.';
      const issue = issueFor(text, 'the the', 'grammar');
      expect(isFinished(issue, text, text.length)).toBe(false);
    });

    it('is finished once the cursor has left its sentence', () => {
      const text = 'Hello. I went to the the store. ';
      const issue = issueFor(text, 'the the', 'grammar');
      expect(isFinished(issue, text, text.length)).toBe(true);
      expect(isFinished(issue, text, 'Hello'.length)).toBe(true);
      expect(isFinished(issue, text, text.indexOf('store'))).toBe(false);
    });

    it('is finished once the cursor is on the next line', () => {
      const text = 'I went to the the store\nNext';
      const issue = issueFor(text, 'the the', 'grammar');
      expect(isFinished(issue, text, text.length)).toBe(true);
    });
  });
});
