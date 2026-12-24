import { readFileSync } from 'node:fs';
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

  it('keeps every Light text tier at WCAG AA on its surfaces', () => {
    const css = readFileSync(new URL('../appearance.css', import.meta.url), 'utf8');
    const block = css.match(
      /html\[data-experimental-theme='light'\] \{([\s\S]*?)\n\}/,
    )?.[1];
    expect(block).toBeTruthy();
    const token = (name: string): [number, number, number] => {
      const match = block!.match(
        new RegExp(`--brepia-${name}:\\s*(\\d+)\\s+(\\d+)\\s+(\\d+)`),
      );
      expect(match, name).toBeTruthy();
      return [Number(match![1]), Number(match![2]), Number(match![3])];
    };
    const luminance = ([r, g, b]: [number, number, number]) => {
      const channel = (value: number) => {
        const srgb = value / 255;
        return srgb <= 0.03928
          ? srgb / 12.92
          : ((srgb + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const contrast = (
      foreground: [number, number, number],
      background: [number, number, number],
    ) => {
      const [lighter, darker] = [luminance(foreground), luminance(background)].sort(
        (a, b) => b - a,
      );
      return (lighter + 0.05) / (darker + 0.05);
    };

    const surfaces = ['canvas', 'surface-1', 'surface-2', 'neutral-900'].map(token);
    for (const text of [
      'text-primary',
      'text-secondary',
      'text-tertiary',
      'neutral-400',
      'accent',
      'warning',
      'danger',
      'success',
    ]) {
      for (const surface of surfaces) {
        expect(contrast(token(text), surface), `${text} on surface`).toBeGreaterThanOrEqual(4.5);
      }
    }
    // White label text on the petrol primary button, rest and hover.
    expect(contrast([255, 255, 255], token('primary-button'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast([255, 255, 255], token('primary-button-hover'))).toBeGreaterThanOrEqual(4.5);
    // Luminance steps: paper page darker than the warm-white card.
    expect(luminance(token('canvas'))).toBeLessThan(luminance(token('surface-1')));
    expect(luminance(token('neutral-900'))).toBeLessThan(luminance(token('surface-1')));
  });
});
