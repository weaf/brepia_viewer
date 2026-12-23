import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  EXPERIMENTAL_THEME_STORAGE_KEY,
  experimentalThemeOption,
  readStoredExperimentalTheme,
  type ExperimentalThemeId,
} from '@/lib/experimentalTheme';
import {
  VIEWER_BACKGROUND_LIGHTNESS_EVENT,
  VIEWER_BACKGROUND_STORAGE_KEY,
} from '@/lib/viewerBackground';

export const APPEARANCE_STORAGE_KEY =
  import.meta.env.VITE_PREVIEW_STORAGE_NAMESPACE === 'pr10'
    ? 'brepia-appearance-preview-pr10'
    : 'brepia-appearance';

export type AppearancePreference = 'system' | 'light' | 'dark';
export type ResolvedAppearance = 'light' | 'dark';

type AppearanceContextValue = {
  appearance: AppearancePreference;
  resolvedAppearance: ResolvedAppearance;
  setAppearance: (appearance: AppearancePreference) => void;
  /** Experimental theme from the Experimental menu; 'default' = current look. */
  experimentalTheme: ExperimentalThemeId;
  setExperimentalTheme: (theme: ExperimentalThemeId) => void;
};

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

export function isAppearancePreference(
  value: string | null,
): value is AppearancePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

export function readStoredAppearance(): AppearancePreference {
  if (typeof window === 'undefined') return 'dark';

  try {
    const stored = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    return isAppearancePreference(stored) ? stored : 'dark';
  } catch {
    return 'dark';
  }
}

export function resolveAppearance(
  preference: AppearancePreference,
  systemPrefersDark: boolean,
): ResolvedAppearance {
  if (preference === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }

  return preference;
}

function applyResolvedAppearance(
  preference: AppearancePreference,
  resolved: ResolvedAppearance,
  experimentalTheme: ExperimentalThemeId,
) {
  const root = document.documentElement;
  root.dataset.appearance = preference;
  root.dataset.theme = resolved;
  root.dataset.experimentalTheme = experimentalTheme;
  root.classList.toggle('dark', resolved === 'dark');
  root.style.colorScheme = resolved;

  const themeColor = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  if (themeColor) {
    themeColor.content =
      experimentalThemeOption(experimentalTheme).canvasColor ??
      (resolved === 'dark' ? '#191A1A' : '#F6F6F6');
  }
}

/**
 * A non-default experimental theme forces its own light/dark variable set;
 * Default follows the stored appearance preference exactly as before.
 */
export function resolveThemedAppearance(
  preference: AppearancePreference,
  systemPrefersDark: boolean,
  experimentalTheme: ExperimentalThemeId,
): ResolvedAppearance {
  return (
    experimentalThemeOption(experimentalTheme).resolvedAppearance ??
    resolveAppearance(preference, systemPrefersDark)
  );
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  // Keep the server render and the first client render identical. The inline
  // bootstrap in __root.tsx already paints the stored theme before CSS loads;
  // the provider reconciles its React state after hydration.
  const [appearance, setAppearanceState] =
    useState<AppearancePreference>('dark');
  const [resolvedAppearance, setResolvedAppearance] =
    useState<ResolvedAppearance>('dark');
  const [experimentalTheme, setExperimentalThemeState] =
    useState<ExperimentalThemeId>('default');
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    setAppearanceState(readStoredAppearance());
    setExperimentalThemeState(readStoredExperimentalTheme());
    setInitialized(true);
  }, []);

  useEffect(() => {
    if (!initialized) return;

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const syncAppearance = () => {
      const resolved = resolveThemedAppearance(
        appearance,
        mediaQuery.matches,
        experimentalTheme,
      );
      setResolvedAppearance(resolved);
      applyResolvedAppearance(appearance, resolved, experimentalTheme);
    };

    syncAppearance();

    if (appearance !== 'system' || experimentalTheme !== 'default') return;

    mediaQuery.addEventListener('change', syncAppearance);
    return () => mediaQuery.removeEventListener('change', syncAppearance);
  }, [appearance, experimentalTheme, initialized]);

  const setAppearance = useCallback((nextAppearance: AppearancePreference) => {
    setInitialized(true);
    setAppearanceState(nextAppearance);

    try {
      window.localStorage.setItem(APPEARANCE_STORAGE_KEY, nextAppearance);
    } catch {
      // Appearance still applies for the current session when storage is blocked.
    }
  }, []);

  const setExperimentalTheme = useCallback(
    (nextTheme: ExperimentalThemeId) => {
      setInitialized(true);
      setExperimentalThemeState(nextTheme);

      try {
        window.localStorage.setItem(
          EXPERIMENTAL_THEME_STORAGE_KEY,
          nextTheme,
        );
        // Start the 3D backdrop at the theme's suggested brightness so the
        // viewer matches the UI; the brightness slider overrides it from
        // there and its value persists until another theme is picked.
        const lightness =
          experimentalThemeOption(nextTheme).suggestedViewerLightness;
        window.localStorage.setItem(
          VIEWER_BACKGROUND_STORAGE_KEY,
          String(lightness),
        );
        window.dispatchEvent(
          new CustomEvent(VIEWER_BACKGROUND_LIGHTNESS_EVENT, {
            detail: lightness,
          }),
        );
      } catch {
        // The theme still applies for the current session when storage is blocked.
      }
    },
    [],
  );

  const value = useMemo(
    () => ({
      appearance,
      resolvedAppearance,
      setAppearance,
      experimentalTheme,
      setExperimentalTheme,
    }),
    [
      appearance,
      resolvedAppearance,
      setAppearance,
      experimentalTheme,
      setExperimentalTheme,
    ],
  );

  return (
    <AppearanceContext.Provider value={value}>
      {children}
    </AppearanceContext.Provider>
  );
}


export function useAppearance(): AppearanceContextValue {
  const context = useContext(AppearanceContext);
  if (!context) {
    throw new Error('useAppearance must be used within AppearanceProvider');
  }
  return context;
}
