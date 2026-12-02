import { describe, expect, it } from 'vitest';

import { HIT_SLOP, hitDistance, nearestHit, nearestLine } from '../../src/ui/underlines';

const box = { left: 100, right: 150, top: 20, bottom: 40 };

describe('hitDistance', () => {
  it('is zero on the word', () => {
    expect(hitDistance(box, 120, 30)).toBe(0);
  });

  it.each([
    ['left', box.left - HIT_SLOP.x, 30],
    ['right', box.right + HIT_SLOP.x, 30],
    ['top', 120, box.top - HIT_SLOP.top],
    ['bottom', 120, box.bottom + HIT_SLOP.bottom],
  ])('reaches the edge of the zone on the %s', (_side, x, y) => {
    expect(hitDistance(box, x, y)).toBeLessThan(Infinity);
  });

  it.each([
    ['left', box.left - HIT_SLOP.x - 1, 30],
    ['right', box.right + HIT_SLOP.x + 1, 30],
    ['top', 120, box.top - HIT_SLOP.top - 1],
    ['bottom', 120, box.bottom + HIT_SLOP.bottom + 1],
  ])('stops past the zone on the %s', (_side, x, y) => {
    expect(hitDistance(box, x, y)).toBe(Infinity);
  });
});

describe('nearestHit', () => {
  // Two words with a 4px space between them, so their zones overlap.
  const first = { left: 100, right: 130, top: 20, bottom: 40 };
  const second = { left: 134, right: 160, top: 20, bottom: 40 };
  const words = [
    ['first', first],
    ['second', second],
  ] as const;

  it('prefers the word under the pointer', () => {
    expect(nearestHit(words, 129, 30)).toBe('first');
    expect(nearestHit(words, 135, 30)).toBe('second');
  });

  it('prefers the nearer word in the space between them', () => {
    expect(nearestHit(words, 131, 30)).toBe('first');
    expect(nearestHit(words, 133, 30)).toBe('second');
  });

  it('finds nothing far from both', () => {
    expect(nearestHit(words, 300, 30)).toBeUndefined();
  });
});

describe('nearestLine', () => {
  it('picks the line of a wrapped word that is nearest to the pointer', () => {
    const lines = [
      { left: 300, right: 340, top: 20, bottom: 40 },
      { left: 0, right: 30, top: 50, bottom: 70 },
    ];
    expect(nearestLine(lines, 44)).toBe(lines[0]);
    expect(nearestLine(lines, 47)).toBe(lines[1]);
  });
});
