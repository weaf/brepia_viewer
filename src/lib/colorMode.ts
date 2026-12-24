/**
 * Light/dark color mode, toggled by the sun/moon button in the header
 * and remembered per device. Dark is the established appearance
 * exactly as before; light is the warm studio theme. The palettes live
 * in src/appearance.css under `html[data-color-mode='light']`; this
 * module only carries the metadata the UI and 3D viewer need. Keep in
 * sync with the first-paint bootstrap in src/routes/__root.tsx.
 *
 * The storage key is the one the short-lived experimental themes used:
 * a stored 'light' still means light, while a removed color theme
 * (ocean/forest/ember/contrast) or anything unknown lands on dark and
 * is cleaned up, never a broken state.
 */
export const COLOR_MODE_STORAGE_KEY = 'brepia-experimental-theme';

export type ColorMode = 'dark' | 'light';

export interface ColorModeOption {
  id: ColorMode;
  /** Browser chrome color while the mode is active. */
  canvasColor: string;
  /**
   * Tint applied to the 3D viewer background. The brightness slider
   * keeps owning lightness; light mode only adds a warm hue so pale
   * models keep contrast, dark keeps the established neutral gray.
   */
  viewerTint: { hue: number; saturation: number };
  /**
   * Viewer background lightness applied when the mode is toggled, so
   * the 3D view starts out matching the UI. The slider can override
   * it right away and that choice persists until the next toggle.
   */
  suggestedViewerLightness: number;
}

export const COLOR_MODES: Record<ColorMode, ColorModeOption> = {
  dark: {
    id: 'dark',
    canvasColor: '#191A1A',
    viewerTint: { hue: 0, saturation: 0 },
    suggestedViewerLightness: 23,
  },
  light: {
    id: 'light',
    canvasColor: '#E9E6DE',
    // Warm studio backdrop, a step darker than the page so pale
    // models keep contrast; the slider still owns lightness.
    viewerTint: { hue: 42, saturation: 22 },
    suggestedViewerLightness: 76,
  },
};

export function colorModeOption(mode: ColorMode): ColorModeOption {
  return COLOR_MODES[mode];
}

/**
 * Stored mode, or null when no explicit toggle choice exists yet
 * (first visit, or a removed color theme, which is cleaned up here).
 */
export function readStoredColorMode(): ColorMode | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(COLOR_MODE_STORAGE_KEY);
    if (stored === 'light') return 'light';
    if (stored === 'dark' || stored === 'default') return 'dark';
    if (stored !== null) {
      window.localStorage.removeItem(COLOR_MODE_STORAGE_KEY);
    }
    return null;
  } catch {
    return null;
  }
}
