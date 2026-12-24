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
  COLOR_MODE_STORAGE_KEY,
  colorModeOption,
  readStoredColorMode,
  type ColorMode,
} from '@/lib/colorMode';
import {
  VIEWER_BACKGROUND_LIGHTNESS_EVENT,
  VIEWER_BACKGROUND_STORAGE_KEY,
} from '@/lib/viewerBackground';

export const APPEARANCE_STORAGE_KEY =
  import.meta.env.VITE_PREVIEW_STORAGE_NAMESPACE === 'pr10'
    ? 'brepia-appearance-preview-pr10'
    : 'brepia-appearance';

export type AppearancePreference = 'system' | 'light' | 'dark';
export type ResolvedAppearance = ColorMode;

type AppearanceContextValue = {
  appearance: AppearancePreference;
  resolvedAppearance: ResolvedAppearance;
  setAppearance: (appearance: AppearancePreference) => void;
  /** Light/dark mode from the header toggle; dark is the established look. */
  colorMode: ColorMode;
  setColorMode: (mode: ColorMode) => void;
  toggleColorMode: () => void;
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

function applyColorMode(mode: ColorMode) {
  const root = document.documentElement;
  root.dataset.appearance = mode;
  root.dataset.theme = mode;
  root.dataset.colorMode = mode;
  root.classList.toggle('dark', mode === 'dark');
  root.style.colorScheme = mode;

  const themeColor = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  if (themeColor) {
    themeColor.content = colorModeOption(mode).canvasColor;
  }
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  // Keep the server render and the first client render identical. The inline
  // bootstrap in __root.tsx already paints the stored mode before CSS loads;
  // the provider reconciles its React state after hydration.
  const [appearance, setAppearanceState] =
    useState<AppearancePreference>('dark');
  const [colorMode, setColorModeState] = useState<ColorMode>('dark');
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    const preference = readStoredAppearance();
    setAppearanceState(preference);
    // An explicit toggle choice wins; before the first toggle the
    // stored light/dark/system preference decides, as before. A
    // removed color theme was already cleaned up by the reader and
    // lands on dark through the preference default.
    const storedMode = readStoredColorMode();
    setColorModeState(
      storedMode ??
        resolveAppearance(
          preference,
          window.matchMedia('(prefers-color-scheme: dark)').matches,
        ),
    );
    setInitialized(true);
  }, []);

  useEffect(() => {
    if (!initialized) return;
    applyColorMode(colorMode);
  }, [colorMode, initialized]);

  const setColorMode = useCallback((nextMode: ColorMode) => {
    setInitialized(true);
    setColorModeState(nextMode);
    setAppearanceState(nextMode);

    try {
      window.localStorage.setItem(COLOR_MODE_STORAGE_KEY, nextMode);
      window.localStorage.setItem(APPEARANCE_STORAGE_KEY, nextMode);
      // Start the 3D backdrop at the mode's suggested brightness so the
      // viewer matches the UI; the brightness slider overrides it from
      // there and its value persists until the next toggle.
      const lightness = colorModeOption(nextMode).suggestedViewerLightness;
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
      // The mode still applies for the current session when storage is blocked.
    }
  }, []);

  const toggleColorMode = useCallback(() => {
    setColorMode(colorMode === 'light' ? 'dark' : 'light');
  }, [colorMode, setColorMode]);

  const setAppearance = useCallback(
    (nextAppearance: AppearancePreference) => {
      setAppearanceState(nextAppearance);
      try {
        window.localStorage.setItem(APPEARANCE_STORAGE_KEY, nextAppearance);
      } catch {
        // Appearance still applies for the current session when storage is blocked.
      }
      if (nextAppearance !== 'system') {
        setColorMode(nextAppearance);
      }
    },
    [setColorMode],
  );

  const value = useMemo(
    () => ({
      appearance,
      resolvedAppearance: colorMode,
      setAppearance,
      colorMode,
      setColorMode,
      toggleColorMode,
    }),
    [appearance, colorMode, setAppearance, setColorMode, toggleColorMode],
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
