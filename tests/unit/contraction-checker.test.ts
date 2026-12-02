import { describe, expect, it } from 'vitest';

import { CombinedChecker } from '../../src/engine/combined-checker';
import { ContractionChecker } from '../../src/engine/contraction-checker';
import type { Checker, Issue } from '../../src/engine/types';

const checker = new ContractionChecker();

/** The flagged text and its only fix, for each issue. */
async function fixesFor(text: string): Promise<[string, string][]> {
  const issues = await checker.check(text);
  return issues.map((issue) => {
    const [fix] = issue.fixes;
    if (fix?.kind !== 'replace' || issue.fixes.length !== 1) throw new Error('Expected one fix');
    return [text.slice(issue.start, issue.end), fix.text];
  });
}

describe('ContractionChecker', () => {
  it('finds contractions with a space instead of an apostrophe', async () => {
    expect(await fixesFor('I don t know.')).toEqual([['don t', "don't"]]);
    expect(await fixesFor('I m here, you re there.')).toEqual([
      ['I m', "I'm"],
      ['you re', "you're"],
    ]);
    expect(await fixesFor('It s late and I can t stay, so I ll go.')).toEqual([
      ['It s', "It's"],
      ['can t', "can't"],
      ['I ll', "I'll"],
    ]);
    expect(await fixesFor('We couldn t, we won t, and we should ve.')).toEqual([
      ['couldn t', "couldn't"],
      ['won t', "won't"],
      ['should ve', "should've"],
    ]);
  });

  it('reports issues as certain spelling mistakes', async () => {
    const [issue] = await checker.check('I m here.');
    expect(issue).toEqual({
      start: 0,
      end: 3,
      category: 'spelling',
      rule: 'SplitContraction',
      message: "Did you mean `I'm`?",
      fixes: [{ kind: 'replace', text: "I'm" }],
    });
  });

  it('keeps the case of what was typed', async () => {
    expect(await fixesFor('DON T go. Don t go.')).toEqual([
      ['DON T', "DON'T"],
      ['Don t', "Don't"],
    ]);
  });

  it('capitalizes "i" in the same fix', async () => {
    expect(await fixesFor('i m here, so i ll stay.')).toEqual([
      ['i m', "I'm"],
      ['i ll', "I'll"],
    ]);
  });

  it('capitalizes a new sentence in the same fix, like Harper', async () => {
    expect(await fixesFor('Hello. don t go! it s late')).toEqual([
      ['don t', "Don't"],
      ['it s', "It's"],
    ]);
    expect(await fixesFor('don t go, he said')).toEqual([['don t', "don't"]]);
  });

  it("follows the text's style of apostrophe", async () => {
    expect(await fixesFor('I don’t know, and I can t say.')).toEqual([['can t', 'can’t']]);
    expect(await fixesFor("I don't know, and I can t say.")).toEqual([['can t', "can't"]]);
  });

  it('finds a contraction right after another pair of words', async () => {
    expect(await fixesFor('so I m done')).toEqual([['I m', "I'm"]]);
  });

  it('accepts a no-break space', async () => {
    expect(await fixesFor('I m here.')).toEqual([['I m', "I'm"]]);
  });

  it('leaves words that only look like contractions alone', async () => {
    for (const text of [
      'I make it.',
      'Hand it to me.',
      'He d like.',
      'I m-dash it.',
      "The don t's list.",
      'Mi m.',
      'Pecan t',
      'I m2 it.',
      'I  m here.',
    ]) {
      expect(await fixesFor(text), text).toEqual([]);
    }
  });
});

describe('CombinedChecker', () => {
  const fixed = (issues: Issue[]): Checker => ({ check: () => Promise.resolve(issues) });
  const issue = (start: number, end: number, rule: string): Issue => ({
    start,
    end,
    category: 'spelling',
    rule,
    message: '',
    fixes: [],
  });

  it('keeps every issue, in order, when none overlap', async () => {
    const combined = new CombinedChecker(
      fixed([issue(10, 12, 'first')]),
      fixed([issue(0, 3, 'second'), issue(20, 25, 'second')]),
    );
    expect((await combined.check('')).map((found) => found.start)).toEqual([0, 10, 20]);
  });

  it("drops later checkers' issues that overlap an earlier checker's", async () => {
    const combined = new CombinedChecker(
      fixed([issue(5, 10, 'first')]),
      fixed([issue(8, 12, 'second'), issue(10, 14, 'second')]),
    );
    expect((await combined.check('')).map((found) => found.rule)).toEqual(['first', 'second']);
  });

  it('lets our rules win over Harper for split contractions', async () => {
    const harper = fixed([issue(0, 4, 'WordChoice')]);
    const combined = new CombinedChecker(new ContractionChecker(), harper);
    expect((await combined.check('It s fine.')).map((found) => found.rule)).toEqual([
      'SplitContraction',
    ]);
  });
});
