import type { IssueCategory } from '../engine/types';

/**
 * When localgrammar fixes an issue without being asked.
 *
 * - `off`: never.
 * - `certain`: only when the engine offers exactly one fix.
 * - `best-guess`: whenever the engine offers a fix, using the one it ranks first.
 */
export type AutoFixMode = 'off' | 'certain' | 'best-guess';

export const AUTO_FIX_MODES: readonly AutoFixMode[] = ['off', 'certain', 'best-guess'];

export const CATEGORIES: readonly IssueCategory[] = ['spelling', 'grammar', 'style'];

export interface Settings {
  autoFix: Readonly<Record<IssueCategory, AutoFixMode>>;
}

export const DEFAULT_SETTINGS: Settings = {
  autoFix: { spelling: 'off', grammar: 'off', style: 'off' },
};

/** Reads settings from storage, keeping the default for anything missing or invalid. */
export function parseSettings(stored: unknown): Settings {
  const autoFix = isObject(stored) && isObject(stored.autoFix) ? stored.autoFix : {};
  return {
    autoFix: Object.fromEntries(
      CATEGORIES.map((category) => {
        const mode = autoFix[category];
        return [category, isAutoFixMode(mode) ? mode : DEFAULT_SETTINGS.autoFix[category]];
      }),
    ) as Record<IssueCategory, AutoFixMode>,
  };
}

function isAutoFixMode(value: unknown): value is AutoFixMode {
  return AUTO_FIX_MODES.includes(value as AutoFixMode);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
