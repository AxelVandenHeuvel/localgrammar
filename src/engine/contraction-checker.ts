import type { Checker, Issue } from './types';

/**
 * Contractions by their ending, with the words that each ending follows.
 *
 * Only pairs that are almost never meant as two separate words are listed. For example, "I m" and
 * "don t" are always contractions, while "he d" could be a name with initials.
 */
const CONTRACTIONS: Readonly<Record<string, readonly string[]>> = {
  t: [
    'ain',
    'aren',
    'can',
    'couldn',
    'didn',
    'doesn',
    'don',
    'hadn',
    'hasn',
    'haven',
    'isn',
    'mightn',
    'mustn',
    'needn',
    'shouldn',
    'wasn',
    'weren',
    'won',
    'wouldn',
  ],
  m: ['i'],
  re: ['they', 'we', 'what', 'who', 'you'],
  ve: ['could', 'i', 'might', 'must', 'should', 'they', 'we', 'would', 'you'],
  ll: ['he', 'i', 'it', 'she', 'that', 'there', 'they', 'we', 'you'],
  d: ['i', 'they', 'we', 'you'],
  s: ['he', 'here', 'it', 'let', 'she', 'that', 'there', 'what', 'where', 'who'],
};

const WORDS = new Set(
  Object.entries(CONTRACTIONS).flatMap(([ending, words]) =>
    words.map((word) => `${word} ${ending}`),
  ),
);

/**
 * A word followed by one space and an ending, where neither continues into a letter, digit,
 * apostrophe, or hyphen. The longest ending is two letters.
 *
 * The space and ending are only looked ahead at, so that the ending can start the next match.
 */
const PAIR = /(?<![\p{L}\p{N}'\u2019-])(\p{L}+)(?=[ \u00A0](\p{L}{1,2})(?![\p{L}\p{N}'\u2019-]))/gu;

/**
 * Whether text ends where a new sentence starts, after the end of another one.
 *
 * Like Harper, this does not count the start of the text, which is often not a sentence.
 */
const AFTER_SENTENCE = /[.!?\u2026]["'\u2019\u201D)\]]*\s+$/u;

/**
 * Finds contractions whose apostrophe was typed as a space, such as "don t" or "I m".
 *
 * Harper reads those as two separate words, which are often both real, so it misses them.
 */
export class ContractionChecker implements Checker {
  check(text: string): Promise<Issue[]> {
    // Follow the text's own style of apostrophe.
    const apostrophe = text.includes('\u2019') && !text.includes("'") ? '\u2019' : "'";
    const issues: Issue[] = [];
    for (const match of text.matchAll(PAIR)) {
      const [, word = '', ending = ''] = match;
      if (!WORDS.has(`${word.toLowerCase()} ${ending.toLowerCase()}`)) continue;
      // Capitals that are missing as well are fixed in the same step, rather than left behind as a
      // second issue.
      const capitalize = word === 'i' || AFTER_SENTENCE.test(text.slice(0, match.index));
      const fixed = (capitalize ? capitalizeFirst(word) : word) + apostrophe + ending;
      issues.push({
        start: match.index,
        end: match.index + word.length + 1 + ending.length,
        category: 'spelling',
        rule: 'SplitContraction',
        message: `Did you mean \`${fixed}\`?`,
        fixes: [{ kind: 'replace', text: fixed }],
      });
    }
    return Promise.resolve(issues);
  }
}

function capitalizeFirst(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}
