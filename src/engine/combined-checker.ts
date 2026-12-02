import type { Checker, Issue } from './types';

/**
 * Combines checkers, earlier ones first.
 *
 * Where issues from different checkers overlap, only the earlier checker's are kept, so the first
 * checker should be the most specific one.
 */
export class CombinedChecker implements Checker {
  private readonly checkers: readonly Checker[];

  constructor(...checkers: Checker[]) {
    this.checkers = checkers;
  }

  async check(text: string): Promise<Issue[]> {
    const results = await Promise.all(this.checkers.map((checker) => checker.check(text)));
    const kept: Issue[] = [];
    for (const issues of results) {
      const fromEarlier = [...kept];
      for (const issue of issues) {
        if (!fromEarlier.some((other) => overlaps(issue, other))) kept.push(issue);
      }
    }
    return kept.sort((a, b) => a.start - b.start || a.end - b.end);
  }
}

function overlaps(a: Issue, b: Issue): boolean {
  return a.start < b.end && b.start < a.end;
}
