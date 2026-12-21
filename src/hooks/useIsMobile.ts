import { useState, useEffect } from 'react';

export const MOBILE_BREAKPOINT = 1024;

/** Current viewport check for event handlers (no stale render state). */
export function isMobileViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < MOBILE_BREAKPOINT;
}

export function useIsMobile(): boolean {
  // Start as desktop so the first client render matches the
  // server-rendered HTML (hydration); the effect corrects it after mount.
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const checkIsMobile = () => {
      setIsMobile(isMobileViewport());
    };

    checkIsMobile();
    window.addEventListener('resize', checkIsMobile);

    return () => window.removeEventListener('resize', checkIsMobile);
  }, []);

  return isMobile;
}
