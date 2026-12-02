import type { Issue } from '../engine/types';

/** Shows underlines in a field and knows where they are on screen. */
export interface Underlines {
  /** Whether the underlines are drawn in the overlay, so it must be shown along with them. */
  readonly needsOverlay: boolean;

  /** Shows underlines for `issues`, whose offsets refer to `text`. */
  render(text: string, issues: readonly Issue[]): void;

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

/** Extra space below the text, in pixels, that still counts as pointing at its underline. */
export const HIT_MARGIN = 3;
