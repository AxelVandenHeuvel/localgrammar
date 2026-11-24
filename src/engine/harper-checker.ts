import { type Lint, type Linter, SuggestionKind } from 'harper.js';

import type { Checker, Fix, Issue, IssueCategory } from './types';

/** Maps Harper's lint kinds onto our three categories. Unknown kinds fall back to `grammar`. */
const CATEGORY_BY_KIND: Readonly<Record<string, IssueCategory>> = {
  Spelling: 'spelling',
  Typo: 'spelling',

  Agreement: 'grammar',
  BoundaryError: 'grammar',
  Capitalization: 'grammar',
  Eggcorn: 'grammar',
  Grammar: 'grammar',
  Malapropism: 'grammar',
  Nonstandard: 'grammar',
  Punctuation: 'grammar',
  Repetition: 'grammar',
  Usage: 'grammar',
  WordOrder: 'grammar',

  Enhancement: 'style',
  Formatting: 'style',
  Miscellaneous: 'style',
  Readability: 'style',
  Redundancy: 'style',
  Regionalism: 'style',
  Style: 'style',
  WordChoice: 'style',
};

export function categoryForKind(kind: string): IssueCategory {
  return CATEGORY_BY_KIND[kind] ?? 'grammar';
}

/** A {@link Checker} backed by a Harper linter. The caller owns the linter's lifecycle. */
export class HarperChecker implements Checker {
  constructor(private readonly linter: Linter) {}

  async check(text: string): Promise<Issue[]> {
    const lints = await this.linter.lint(text, { language: 'plaintext' });
    try {
      return lints.map(toIssue);
    } finally {
      // Lints are backed by WebAssembly memory; free them eagerly instead of waiting for GC.
      for (const lint of lints) lint.free();
    }
  }
}

function toIssue(lint: Lint): Issue {
  const span = lint.span();
  const issue: Issue = {
    start: span.start,
    end: span.end,
    category: categoryForKind(lint.lint_kind()),
    rule: lint.lint_kind(),
    message: lint.message(),
    fixes: toFixes(lint),
  };
  span.free();
  return issue;
}

function toFixes(lint: Lint): Fix[] {
  const fixes: Fix[] = [];
  const seen = new Set<string>();
  for (const suggestion of lint.suggestions()) {
    const fix = toFix(suggestion.kind(), suggestion.get_replacement_text());
    suggestion.free();
    const key = JSON.stringify(fix);
    if (seen.has(key)) continue;
    seen.add(key);
    fixes.push(fix);
  }
  return fixes;
}

function toFix(kind: SuggestionKind, text: string): Fix {
  switch (kind) {
    case SuggestionKind.Replace:
      return { kind: 'replace', text };
    case SuggestionKind.Remove:
      return { kind: 'remove' };
    case SuggestionKind.InsertAfter:
      return { kind: 'insert-after', text };
  }
}
