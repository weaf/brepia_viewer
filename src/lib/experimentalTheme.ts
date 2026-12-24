/**
 * Experimental UI themes, chosen from the Experimental menu and remembered
 * per device. "default" is the established appearance: no theme attribute
 * overrides apply and the stored light/dark/system preference decides, so
 * choosing nothing (or choosing Default) looks exactly as before.
 *
 * The palettes themselves live in src/appearance.css under
 * `html[data-experimental-theme='<id>']`; this module only carries the
 * metadata the UI and the 3D viewer need. Keep the ids in sync with the
 * first-paint bootstrap in src/routes/__root.tsx.
 */
export const EXPERIMENTAL_THEME_STORAGE_KEY = 'brepia-experimental-theme';

export type ExperimentalThemeId =
  | 'default'
  | 'light'
  | 'contrast'
  | 'ocean'
  | 'forest'
  | 'ember';

export interface ExperimentalThemeOption {
  id: ExperimentalThemeId;
  label: string;
  description: string;
  /**
   * Whether the theme forces the light or dark variable set, or null for
   * Default, which follows the stored appearance preference.
   */
  resolvedAppearance: 'light' | 'dark' | null;
  /** Browser chrome color while the theme is active; null keeps Default's. */
  canvasColor: string | null;
  /** Canvas, surface and accent, shown as swatches in the menu. */
  swatches: readonly [string, string, string];
  /**
   * Tint applied to the 3D viewer background. The brightness slider keeps
   * owning lightness; the theme only adds hue/saturation (0 = the neutral
   * gray the viewer has always used), so model colors are never shifted
   * by lighting changes.
   */
  viewerTint: { hue: number; saturation: number };
  /**
   * Viewer background lightness applied when the theme is picked, so the
   * 3D view starts out matching the UI. The slider can override it right
   * away and that choice persists until another theme is picked.
   */
  suggestedViewerLightness: number;
}

export const EXPERIMENTAL_THEMES: readonly ExperimentalThemeOption[] = [
  {
    id: 'default',
    label: 'Default',
    description: 'The current look',
    resolvedAppearance: null,
    canvasColor: null,
    swatches: ['#191A1A', '#212121', '#00A6FF'],
    viewerTint: { hue: 0, saturation: 0 },
    suggestedViewerLightness: 23,
  },
  {
    id: 'light',
    label: 'Light',
    description: 'Warm paper, petrol accent',
    resolvedAppearance: 'light',
    canvasColor: '#E9E6DE',
    swatches: ['#E9E6DE', '#FBFAF7', '#0E6E6B'],
    // Warm studio backdrop, a step darker than the old near-white wash
    // so pale models keep contrast; the slider still owns lightness.
    viewerTint: { hue: 42, saturation: 16 },
    suggestedViewerLightness: 82,
  },
  {
    id: 'contrast',
    label: 'High contrast',
    description: 'Black, white and yellow',
    resolvedAppearance: 'dark',
    canvasColor: '#000000',
    swatches: ['#000000', '#1A1A1A', '#FFD60A'],
    viewerTint: { hue: 0, saturation: 0 },
    suggestedViewerLightness: 6,
  },
  {
    id: 'ocean',
    label: 'Ocean',
    description: 'Deep blue',
    resolvedAppearance: 'dark',
    canvasColor: '#0B1622',
    swatches: ['#0B1622', '#10202F', '#4CC3FF'],
    viewerTint: { hue: 210, saturation: 45 },
    suggestedViewerLightness: 16,
  },
  {
    id: 'forest',
    label: 'Forest',
    description: 'Dark green',
    resolvedAppearance: 'dark',
    canvasColor: '#0E1A13',
    swatches: ['#0E1A13', '#15241A', '#4ADE80'],
    viewerTint: { hue: 140, saturation: 35 },
    suggestedViewerLightness: 15,
  },
  {
    id: 'ember',
    label: 'Ember',
    description: 'Warm brown and orange',
    resolvedAppearance: 'dark',
    canvasColor: '#1D1410',
    swatches: ['#1D1410', '#291B14', '#FB923C'],
    viewerTint: { hue: 24, saturation: 40 },
    suggestedViewerLightness: 16,
  },
];

export function isExperimentalThemeId(
  value: string | null,
): value is ExperimentalThemeId {
  return EXPERIMENTAL_THEMES.some((theme) => theme.id === value);
}

export function experimentalThemeOption(
  id: ExperimentalThemeId,
): ExperimentalThemeOption {
  return (
    EXPERIMENTAL_THEMES.find((theme) => theme.id === id) ??
    EXPERIMENTAL_THEMES[0]
  );
}

export function readStoredExperimentalTheme(): ExperimentalThemeId {
  if (typeof window === 'undefined') return 'default';

  try {
    const stored = window.localStorage.getItem(
      EXPERIMENTAL_THEME_STORAGE_KEY,
    );
    return isExperimentalThemeId(stored) ? stored : 'default';
  } catch {
    return 'default';
  }
}
