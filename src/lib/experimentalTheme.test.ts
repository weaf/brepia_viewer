import { describe, expect, it } from 'vitest';
import {
  EXPERIMENTAL_THEMES,
  EXPERIMENTAL_THEME_STORAGE_KEY,
  experimentalThemeOption,
  isExperimentalThemeId,
  readStoredExperimentalTheme,
} from './experimentalTheme';

describe('experimental themes', () => {
  it('offers Default first plus distinct alternatives', () => {
    expect(EXPERIMENTAL_THEMES[0].id).toBe('default');
    expect(EXPERIMENTAL_THEMES.length).toBeGreaterThanOrEqual(5);
    const ids = EXPERIMENTAL_THEMES.map((theme) => theme.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('light');
    expect(ids).toContain('contrast');
  });

  it('keeps Default identical to the pre-theme appearance', () => {
    const fallback = experimentalThemeOption('default');
    // No forced light/dark set, no browser-chrome override, no viewer tint,
    // and the established viewer background lightness (#3B3B3B).
    expect(fallback.resolvedAppearance).toBeNull();
    expect(fallback.canvasColor).toBeNull();
    expect(fallback.viewerTint.saturation).toBe(0);
    expect(fallback.suggestedViewerLightness).toBe(23);
  });

  it('validates stored ids and falls back to Default', () => {
    expect(isExperimentalThemeId('ocean')).toBe(true);
    expect(isExperimentalThemeId('default')).toBe(true);
    expect(isExperimentalThemeId('neon')).toBe(false);
    expect(isExperimentalThemeId(null)).toBe(false);
    expect(readStoredExperimentalTheme()).toBe('default');
    expect(EXPERIMENTAL_THEME_STORAGE_KEY).toBe('brepia-experimental-theme');
  });

  it('gives every theme swatches and a usable viewer suggestion', () => {
    for (const theme of EXPERIMENTAL_THEMES) {
      expect(theme.swatches).toHaveLength(3);
      expect(theme.suggestedViewerLightness).toBeGreaterThanOrEqual(0);
      expect(theme.suggestedViewerLightness).toBeLessThanOrEqual(100);
      if (theme.id !== 'default') {
        expect(theme.resolvedAppearance).not.toBeNull();
        expect(theme.canvasColor).toMatch(/^#[0-9A-F]{6}$/);
      }
    }
    // Light theme suggests a bright backdrop; dark themes suggest dark ones.
    expect(experimentalThemeOption('light').suggestedViewerLightness).toBeGreaterThan(50);
    expect(experimentalThemeOption('ocean').suggestedViewerLightness).toBeLessThan(50);
  });
});
