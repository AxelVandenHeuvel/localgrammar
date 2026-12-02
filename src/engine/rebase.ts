import type { Issue } from './types';

/** A piece of text, between two UTF-16 offsets. */
export interface Span {
  start: number;
  end: number;
}

const WORD_CHARACTER = /[\p{L}\p{N}'’_-]/u;

function isWordCharacter(character: string | undefined): boolean {
  return character !== undefined && WORD_CHARACTER.test(character);
}

/**
 * Carries issues, or other spans, over from `before` to `after`, so underlines follow their text.
 *
 * Spans after the edit are shifted. Spans whose text was edited, or whose word was extended, are
 * dropped, and for issues the next check decides whether they still apply.
 */
export function rebaseSpans<T extends Span>(
  spans: readonly T[],
  before: string,
  after: string,
): T[] {
  const shortest = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < shortest && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < shortest - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++;
  }

  const editEnd = before.length - suffix;
  const delta = after.length - before.length;

  return spans.flatMap((span) => {
    if (span.end <= prefix) {
      const extended = span.end === prefix && isWordCharacter(after[span.end]);
      return extended ? [] : [span];
    }
    if (span.start >= editEnd) {
      const start = span.start + delta;
      const extended = span.start === editEnd && isWordCharacter(after[start - 1]);
      return extended ? [] : [{ ...span, start, end: span.end + delta }];
    }
    return [];
  });
}

/**
 * Returns `next`, but with the same objects as `previous` for issues that have not changed.
 *
 * This lets a popover stay open when a new check finds the same issue again.
 */
export function reuseIssues(previous: readonly Issue[], next: readonly Issue[]): Issue[] {
  const known = new Map(previous.map((issue) => [JSON.stringify(issue), issue]));
  return next.map((issue) => known.get(JSON.stringify(issue)) ?? issue);
}
