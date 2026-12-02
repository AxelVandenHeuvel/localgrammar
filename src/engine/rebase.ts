import type { Issue } from './types';

const WORD_CHARACTER = /[\p{L}\p{N}'’_-]/u;

function isWordCharacter(character: string | undefined): boolean {
  return character !== undefined && WORD_CHARACTER.test(character);
}

/**
 * Carries issues over from `before` to `after`, so underlines follow their text between checks.
 *
 * Issues after the edit are shifted. Issues whose text was edited, or whose word was extended, are
 * dropped until the next check decides whether they still apply.
 */
export function rebaseIssues(issues: readonly Issue[], before: string, after: string): Issue[] {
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

  return issues.flatMap((issue) => {
    if (issue.end <= prefix) {
      const extended = issue.end === prefix && isWordCharacter(after[issue.end]);
      return extended ? [] : [issue];
    }
    if (issue.start >= editEnd) {
      const start = issue.start + delta;
      const extended = issue.start === editEnd && isWordCharacter(after[start - 1]);
      return extended ? [] : [{ ...issue, start, end: issue.end + delta }];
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
