import type { Fix } from '../engine/types';

/** The button label for a fix, where `original` is the issue's text. */
export function fixLabel(fix: Fix, original: string): string {
  switch (fix.kind) {
    case 'replace':
      if (fix.text === '') return `Remove “${original}”`;
      if (fix.text.trim() === '') return fix.text === ' ' ? 'Use one space' : 'Fix spacing';
      return fix.text;
    case 'remove':
      return original.trim() === '' ? 'Remove extra space' : `Remove “${original}”`;
    case 'insert-after':
      return fix.text.trim() === '' ? 'Add a space' : `${original}${fix.text}`;
  }
}
