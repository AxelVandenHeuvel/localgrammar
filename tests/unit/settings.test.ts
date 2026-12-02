import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS, parseSettings } from '../../src/settings/settings';

describe('parseSettings', () => {
  it('turns auto-fix off when nothing is stored', () => {
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.autoFix).toEqual({ spelling: 'off', grammar: 'off', style: 'off' });
  });

  it('reads stored choices', () => {
    const stored = { autoFix: { spelling: 'best-guess', grammar: 'certain', style: 'off' } };
    expect(parseSettings(stored)).toEqual(stored);
  });

  it('keeps the default for anything missing or invalid', () => {
    expect(parseSettings({ autoFix: { spelling: 'best-guess', grammar: 'always' } })).toEqual({
      autoFix: { spelling: 'best-guess', grammar: 'off', style: 'off' },
    });
    expect(parseSettings({ autoFix: 'on' })).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('garbage')).toEqual(DEFAULT_SETTINGS);
  });
});
