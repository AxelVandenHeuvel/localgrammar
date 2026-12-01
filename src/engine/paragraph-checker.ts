import type { Checker, Issue } from './types';

export interface Paragraph {
  /** Offset of the paragraph in the full text. */
  start: number;
  text: string;
}

/**
 * Splits text at blank lines.
 *
 * Single line breaks do not split, because hard-wrapped text continues its sentence on the next line.
 */
export function splitParagraphs(text: string): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  const add = (start: number, end: number) => {
    const paragraph = text.slice(start, end);
    if (paragraph.trim() !== '') paragraphs.push({ start, text: paragraph });
  };

  let start = 0;
  for (const separator of text.matchAll(/\n[^\S\n]*\n/g)) {
    add(start, separator.index);
    start = separator.index + separator[0].length;
  }
  add(start, text.length);
  return paragraphs;
}

/** Wraps a {@link Checker} so that only paragraphs changed since the last check are sent to it. */
export class ParagraphChecker implements Checker {
  /** Results for the paragraphs of the most recent text only, so it cannot grow without bound. */
  private cache = new Map<string, Promise<Issue[]>>();

  constructor(private readonly inner: Checker) {}

  async check(text: string): Promise<Issue[]> {
    const previous = this.cache;
    const current = new Map<string, Promise<Issue[]>>();
    const pending = splitParagraphs(text).map((paragraph) => {
      const result =
        current.get(paragraph.text) ??
        previous.get(paragraph.text) ??
        this.inner.check(paragraph.text);
      current.set(paragraph.text, result);
      return result.then((issues) => issues.map((issue) => shiftIssue(issue, paragraph.start)));
    });
    this.cache = current;

    try {
      return (await Promise.all(pending)).flat();
    } catch (error) {
      // Never cache failures, so the next check retries.
      this.cache = new Map();
      throw error;
    }
  }
}

function shiftIssue(issue: Issue, offset: number): Issue {
  return { ...issue, start: issue.start + offset, end: issue.end + offset };
}
