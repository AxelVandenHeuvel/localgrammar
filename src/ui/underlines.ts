import type { Span } from '../engine/rebase';
import type { Issue } from '../engine/types';

/** Shows underlines in a field and knows where they are on screen. */
export interface Underlines {
  /** Whether the underlines are drawn in the overlay, so it must be shown along with them. */
  readonly needsOverlay: boolean;

  /**
   * Shows underlines for `issues`, and briefly marks text that was just fixed automatically.
   *
   * All offsets refer to `text`.
   */
  render(text: string, issues: readonly Issue[], fixed: readonly Span[]): void;

  /** Removes all underlines. */
  clear(): void;

  /** Catches up with page changes that fire no event, such as the field moving. */
  sync(): void;

  /** Marks the issue whose popover is open. */
  setActive(issue: Issue | undefined): void;

  /** The issue at a point in the viewport. */
  issueAt(x: number, y: number): Issue | undefined;

  /** Where an issue is visible on screen, preferring the line nearest to `y` if it wraps. */
  anchorFor(issue: Issue, y?: number): DOMRect | undefined;
}

/**
 * How far around a flagged word, in viewport pixels, the pointer still counts as on it.
 *
 * Nothing about it is visible. The bottom is the largest, so that it includes the wave.
 */
export const HIT_SLOP = { x: 6, top: 4, bottom: 10 };

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** How far a point is from a box, or Infinity if it is outside the hover zone around it. */
export function hitDistance(box: Box, x: number, y: number): number {
  const isNear =
    x >= box.left - HIT_SLOP.x &&
    x <= box.right + HIT_SLOP.x &&
    y >= box.top - HIT_SLOP.top &&
    y <= box.bottom + HIT_SLOP.bottom;
  if (!isNear) return Infinity;
  const dx = Math.max(box.left - x, 0, x - box.right);
  const dy = Math.max(box.top - y, 0, y - box.bottom);
  return Math.hypot(dx, dy);
}

/** The item whose box is nearest to a point, among those whose hover zone contains it. */
export function nearestHit<T>(
  items: Iterable<readonly [T, Box]>,
  x: number,
  y: number,
): T | undefined {
  let nearest: T | undefined;
  let nearestDistance = Infinity;
  for (const [item, box] of items) {
    const distance = hitDistance(box, x, y);
    if (distance < nearestDistance) {
      nearest = item;
      nearestDistance = distance;
    }
  }
  return nearest;
}

/** The box on the line nearest to `y`, for a word that wraps onto several lines. */
export function nearestLine<T extends Box>(boxes: readonly T[], y: number): T | undefined {
  let nearest: T | undefined;
  let nearestDistance = Infinity;
  for (const box of boxes) {
    const distance = Math.max(box.top - y, 0, y - box.bottom);
    if (distance < nearestDistance) {
      nearest = box;
      nearestDistance = distance;
    }
  }
  return nearest;
}
