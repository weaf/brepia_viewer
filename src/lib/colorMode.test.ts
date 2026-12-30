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

  it('keeps the orientation cube readable in both modes', () => {
    const rgb = (hex: string): [number, number, number] => [
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16),
    ];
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
    // drei multiplies the whole face texture by the hover color.
    const multiply = (
      a: [number, number, number],
      b: [number, number, number],
    ): [number, number, number] => [
      Math.round((a[0] * b[0]) / 255),
      Math.round((a[1] * b[1]) / 255),
      Math.round((a[2] * b[2]) / 255),
    ];

    for (const mode of ['dark', 'light'] as const) {
      const cube = colorModeOption(mode).viewCube;
      const face = rgb(cube.face);
      const text = rgb(cube.text);
      const stroke = rgb(cube.stroke);
      const hover = rgb(cube.hover);
      // Label text at WCAG AA on the face, at rest and on hover.
      expect(contrast(text, face), `${mode} cube text`).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(multiply(text, hover), multiply(face, hover)),
        `${mode} cube hover text`,
      ).toBeGreaterThanOrEqual(4.5);
      // The edge stroke is clearly distinct from the face.
      expect(contrast(stroke, face), `${mode} cube stroke`).toBeGreaterThanOrEqual(3);
      // Against either backdrop extreme (brightness slider 0 or 100)
      // the face or the stroke defines the cube.
      for (const backdrop of [[0, 0, 0], [255, 255, 255]] as const) {
        expect(
          Math.max(contrast(face, [...backdrop]), contrast(stroke, [...backdrop])),
          `${mode} cube against backdrop ${backdrop[0]}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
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
