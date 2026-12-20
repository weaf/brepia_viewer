import { useEffect, useRef, useState, type ReactNode } from "react";
import { Info, X } from "lucide-react";

/**
 * Mobile-only discreet info button overlaying the 3D viewer. The viewer
 * detail sections (Parts & colors, Print readiness, OpenSCAD console)
 * stay hidden behind it instead of taking rows under the viewer; tapping
 * opens them in a sheet below the viewer. A badge shows the number of
 * warnings/errors so problems are not missed while hidden.
 */
export function MobileViewerInfo({
  warningCount,
  children,
}: {
  warningCount: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open ]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-testid="viewer-info-button"
        className="absolute right-3 top-[4.25rem] z-30 flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-black/60 text-white/85"
        aria-label={
          warningCount > 0
            ? `Model information, ${warningCount} ${warningCount === 1 ? "warning" : "warnings"}`
            : "Model information"
        }
        aria-expanded={open}
        aria-controls="viewer-info-sheet"
        title="Model information"
        onClick={() => setOpen((value) => !value)}
      >
        <Info className="h-5 w-5" aria-hidden="true" />
        {warningCount > 0 && (
          <span
            data-testid="viewer-info-badge"
            aria-hidden="true"
            className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 animate-pulse items-center justify-center rounded-full bg-amber-400 px-1 text-[11px] font-semibold text-black"
          >
            {warningCount}
          </span>
        )}
      </button>
      {open && (
        <div
          id="viewer-info-sheet"
          data-testid="viewer-info-sheet"
          role="region"
          aria-label="Model information"
          className="z-10 shrink-0 bg-adam-neutral-800"
        >
          <div className="flex items-center justify-between border-t border-white/15 px-3 py-1.5">
            <span className="text-xs font-medium text-adam-text-primary">
              Model information
            </span>
            <button
              ref={closeRef}
              type="button"
              className="flex h-11 w-11 items-center justify-center rounded-full text-adam-neutral-300"
              aria-label="Close model information"
              onClick={() => {
                setOpen(false);
                buttonRef.current?.focus();
              }}
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="max-h-[55dvh] overflow-y-auto">{children}</div>
        </div>
      )}
    </>
  );
}
