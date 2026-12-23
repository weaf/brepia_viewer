import { describe, expect, it } from 'vitest';
import {
  APPEARANCE_STORAGE_KEY, isAppearancePreference, readStoredAppearance,
  resolveAppearance, resolveThemedAppearance,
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

describe('resolveThemedAppearance', () => {
  it('keeps the stored preference under the default theme', () => {
    expect(resolveThemedAppearance('dark', false, 'default')).toBe('dark');
    expect(resolveThemedAppearance('light', true, 'default')).toBe('light');
    expect(resolveThemedAppearance('system', false, 'default')).toBe('light');
  });
  it('lets a non-default theme force its own light/dark set', () => {
    expect(resolveThemedAppearance('dark', true, 'light')).toBe('light');
    expect(resolveThemedAppearance('light', false, 'ocean')).toBe('dark');
    expect(resolveThemedAppearance('system', false, 'contrast')).toBe('dark');
  });
});
