import type { Fix, Issue } from '../engine/types';
import type { AutoFixMode } from '../settings/settings';

/**
 * Where sentences end: closing punctuation followed by space or the end of the text, or a line
 * break. Closing quotes and brackets belong to the sentence they close.
 */
const SENTENCE_END = /[.!?…]+["'”’)\]]*(?=\s|$)|\n/g;

/**
 * The fix to apply on the user's behalf, if any.
 *
 * @param canApply Whether a fix can be applied to the field without damaging it.
 */
export function chooseAutoFix(
  issue: Issue,
  mode: AutoFixMode,
  canApply: (fix: Fix) => boolean,
): Fix | undefined {
  switch (mode) {
    case 'off':
      return undefined;
    case 'certain': {
      const [only] = issue.fixes;
      return issue.fixes.length === 1 && only && canApply(only) ? only : undefined;
    }
    case 'best-guess':
      return issue.fixes.find(canApply);
  }
}

/**
 * Whether the user has finished writing the text around an issue, so fixing it cannot get in
 * their way, and the words that follow have had their chance to change what the right fix is.
 *
 * A misspelling is finished once the cursor has left the word. Other issues can depend on the rest
 * of the sentence, so they are finished once the cursor has left a sentence that has ended.
 */
export function isFinished(issue: Issue, text: string, caret: number): boolean {
  if (issue.category === 'spelling') return caret < issue.start || caret > issue.end;
  const sentence = sentenceAround(text, issue.start, issue.end);
  return sentence !== null && (caret < sentence.start || caret > sentence.end);
}

/**
 * The sentence that contains the text between `start` and `end`, or null if it has not ended.
 *
 * It starts right after the previous sentence's punctuation, and ends right after its own, or at
 * the line break that ends it.
 */
export function sentenceAround(
  text: string,
  start: number,
  end: number,
): { start: number; end: number } | null {
  let sentenceStart = 0;
  for (const match of text.matchAll(SENTENCE_END)) {
    const matchEnd = match.index + match[0].length;
    if (matchEnd <= start) {
      sentenceStart = matchEnd;
    } else if (matchEnd >= end) {
      return { start: sentenceStart, end: match[0] === '\n' ? match.index : matchEnd };
    }
  }
  return null;
}
