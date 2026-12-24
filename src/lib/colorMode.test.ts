import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  COLOR_MODE_STORAGE_KEY,
  colorModeOption,
  readStoredColorMode,
} from './colorMode';

describe('light/dark color mode', () => {
  it('keeps dark identical to the established appearance', () => {
    const dark = colorModeOption('dark');
    expect(dark.canvasColor).toBe('#191A1A');
    expect(dark.viewerTint.saturation).toBe(0);
    expect(dark.suggestedViewerLightness).toBe(23);
  });

  it('suggests a bright warm backdrop in light, dark in dark', () => {
    expect(colorModeOption('light').suggestedViewerLightness).toBeGreaterThan(50);
    expect(colorModeOption('light').suggestedViewerLightness).toBeLessThan(88);
    expect(colorModeOption('light').viewerTint.saturation).toBeGreaterThan(0);
  });

  it('has no stored choice without a window and keeps the legacy key', () => {
    expect(readStoredColorMode()).toBeNull();
    expect(COLOR_MODE_STORAGE_KEY).toBe('brepia-experimental-theme');
  });

  it('keeps every Light text tier at WCAG AA on its surfaces', () => {
    const css = readFileSync(new URL('../appearance.css', import.meta.url), 'utf8');
    const block = css.match(
      /html\[data-color-mode='light'\] \{([\s\S]*?)\n\}/,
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
