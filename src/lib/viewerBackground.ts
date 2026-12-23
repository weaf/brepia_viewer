export const VIEWER_BACKGROUND_STORAGE_KEY =
  'brepia.viewer.backgroundLightness';

/**
 * Fired on window when an experimental theme is picked, carrying the
 * theme's suggested background lightness in `detail`. The viewer listens
 * and moves its brightness slider there; the slider stays in charge
 * afterwards.
 */
export const VIEWER_BACKGROUND_LIGHTNESS_EVENT =
  'brepia:viewer-background-lightness';

/** Resolve the saved viewer brightness without confusing a missing key with zero. */
export function resolveViewerBackgroundLightness(
  storedValue: string | null,
  fallbackLightness: number,
): number {
  if (storedValue === null || storedValue.trim() === "") {
    return fallbackLightness;
  }
  const value = Number(storedValue);
  return Number.isFinite(value)
    ? Math.min(100, Math.max(0, value))
    : fallbackLightness;
}

/**
 * Viewer background color for a slider lightness plus a theme tint.
 * Saturation 0 (Default and High contrast) yields exactly the neutral
 * gray the viewer has always used; other themes only tint the backdrop,
 * never the model's own colors or the scene lighting.
 */
export function themedViewerBackgroundColor(
  lightness: number,
  tint: { hue: number; saturation: number },
): string {
  const clampedLightness = Math.min(100, Math.max(0, lightness)) / 100;
  const saturation = Math.min(100, Math.max(0, tint.saturation)) / 100;
  const hue = ((tint.hue % 360) + 360) % 360;
  const chroma = (1 - Math.abs(2 * clampedLightness - 1)) * saturation;
  const segment = hue / 60;
  const x = chroma * (1 - Math.abs((segment % 2) - 1));
  const match = clampedLightness - chroma / 2;
  const [red, green, blue] =
    segment < 1
      ? [chroma, x, 0]
      : segment < 2
        ? [x, chroma, 0]
        : segment < 3
          ? [0, chroma, x]
          : segment < 4
            ? [0, x, chroma]
            : segment < 5
              ? [x, 0, chroma]
              : [chroma, 0, x];
  const channel = (value: number) =>
    Math.round((value + match) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(red)}${channel(green)}${channel(blue)}`;
}
