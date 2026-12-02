import { describe, expect, it } from 'vitest';

import type { Fix, Issue } from '../../src/engine/types';
import { applyToText, mapOffset, toEdit, trimEdit } from '../../src/fields/edit';
import { fixLabel } from '../../src/ui/fix-label';

const issue: Issue = {
  start: 4,
  end: 8,
  category: 'grammar',
  rule: 'Grammar',
  message: '',
  fixes: [],
};

describe('toEdit', () => {
  it.each<[Fix, ReturnType<typeof toEdit>]>([
    [
      { kind: 'replace', text: 'new' },
      { start: 4, end: 8, text: 'new' },
    ],
    [{ kind: 'remove' }, { start: 4, end: 8, text: '' }],
    [
      { kind: 'insert-after', text: ',' },
      { start: 8, end: 8, text: ',' },
    ],
  ])('converts %o', (fix, edit) => {
    expect(toEdit(issue, fix)).toEqual(edit);
  });
});

describe('mapOffset', () => {
  const edit = { start: 4, end: 8, text: 'longer' };

  it.each([
    ['before the edit', 2, 2],
    ['at its start', 4, 4],
    ['inside it', 6, 10],
    ['at its end', 8, 10],
    ['after it', 12, 14],
  ])('maps an offset %s', (_name, offset, expected) => {
    expect(mapOffset(offset, edit)).toBe(expected);
  });
});

describe('trimEdit', () => {
  it.each([
    ['problm', 'problem', { start: 7, end: 7, text: 'e' }],
    ['the the', 'the', { start: 5, end: 9, text: '' }],
    ['has', 'have', { start: 4, end: 5, text: 've' }],
    ['same', 'same', { start: 6, end: 6, text: '' }],
    // These emoji share their first UTF-16 code unit, which must not be split off.
    ['😀', '😁', { start: 2, end: 4, text: '😁' }],
  ])('reduces "%s" to "%s"', (before, after, expected) => {
    const text = `A ${before}`;
    const trimmed = trimEdit({ start: 2, end: text.length, text: after }, text);

    expect(applyToText(trimmed, text)).toBe(`A ${after}`);
    expect(trimmed.text).toBe(expected.text);
    expect(trimmed.end - trimmed.start).toBe(expected.end - expected.start);
  });
});

describe('fixLabel', () => {
  it.each<[Fix, string, string]>([
    [{ kind: 'replace', text: 'problem' }, 'problm', 'problem'],
    [{ kind: 'replace', text: ' ' }, '  ', 'Use one space'],
    [{ kind: 'replace', text: '' }, 'very', 'Remove “very”'],
    [{ kind: 'remove' }, 'very', 'Remove “very”'],
    [{ kind: 'remove' }, ' ', 'Remove extra space'],
    [{ kind: 'insert-after', text: ',' }, 'However', 'However,'],
    [{ kind: 'insert-after', text: ' ' }, 'a', 'Add a space'],
  ])('labels %o on "%s"', (fix, original, label) => {
    expect(fixLabel(fix, original)).toBe(label);
  });
});
