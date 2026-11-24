/**
 * Engine-agnostic types shared by every part of localgrammar.
 *
 * Nothing outside `src/engine` should depend on a specific engine such as Harper.
 * Everything talks in terms of these types instead, so engines stay replaceable.
 */

/** The broad category of an issue, used for underline colors and auto-fix rules. */
export type IssueCategory = 'spelling' | 'grammar' | 'style';

/** One way to fix an issue. */
export type Fix =
  /** Replace the issue's text with `text`. */
  | { kind: 'replace'; text: string }
  /** Delete the issue's text. */
  | { kind: 'remove' }
  /** Insert `text` right after the issue's text. */
  | { kind: 'insert-after'; text: string };

/** A problem found in a piece of text. */
export interface Issue {
  /** Start offset in UTF-16 code units, the same unit as JavaScript string indices. */
  start: number;
  /** End offset (exclusive) in UTF-16 code units. */
  end: number;
  category: IssueCategory;
  /** The engine's own, more specific kind, such as `Agreement` or `Repetition`. */
  rule: string;
  /** A short, human-readable explanation. */
  message: string;
  /** Candidate fixes, best first, with duplicates removed. */
  fixes: Fix[];
}

/** Anything that can check text and report issues. */
export interface Checker {
  check(text: string): Promise<Issue[]>;
}
