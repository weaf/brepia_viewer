import { useCallback, useState } from "react";

/** Open/closed state for a collapsible panel, persisted in localStorage. */
export function usePersistedOpen(storageKey: string, defaultOpen: boolean) {
  const [open, setOpenState] = useState<boolean>(() => {
    try {
      const stored = window.localStorage.getItem(storageKey);
      if (stored === "open") return true;
      if (stored === "closed") return false;
    } catch { /* storage unavailable */ }
    return defaultOpen;
  });
  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
    try { window.localStorage.setItem(storageKey, next ? "open" : "closed"); } catch { /* ignore */ }
  }, [storageKey]);
  return [open, setOpen] as const;
}
