import { describe, expect, it } from 'vitest';
import {
  APPEARANCE_STORAGE_KEY, isAppearancePreference, readStoredAppearance,
  resolveAppearance,
} from './AppearanceContext';

describe('appearance helpers', () => {
  it('validates preferences', () => {
    expect(isAppearancePreference('dark')).toBe(true);
    expect(isAppearancePreference('light')).toBe(true);
    expect(isAppearancePreference('system')).toBe(true);
    expect(isAppearancePreference('blue')).toBe(false);
    expect(isAppearancePreference(null)).toBe(false);
  });
  it('resolves system preference', () => {
    expect(resolveAppearance('system', true)).toBe('dark');
    expect(resolveAppearance('system', false)).toBe('light');
    expect(resolveAppearance('light', true)).toBe('light');
  });
  it('defaults to dark without a window and exposes a storage key', () => {
    expect(readStoredAppearance()).toBe('dark');
    expect(APPEARANCE_STORAGE_KEY).toContain('brepia-appearance');
  });
});

