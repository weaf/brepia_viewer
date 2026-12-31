import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Tab next to "Customize" and "Gradient" holding the
 * model detail sections (Parts & colors, Print check, OpenSCAD
 * console). A badge shows the number of warnings/errors that need
 * attention so problems are not missed while the tab is inactive.
 */
export function ModelInfoTab({
  selected,
  warningCount,
  tabIndex,
  onSelect,
}: {
  selected: boolean;
  warningCount: number;
  tabIndex: number;
  onSelect: () => void;
}) {
  return (
    <button
      id="model-info-tab"
      type="button"
      role="tab"
      aria-selected={selected}
      aria-controls="model-info-panel"
      aria-label={
        warningCount > 0
          ? `Model info, ${warningCount} ${warningCount === 1 ? "warning" : "warnings"}`
          : "Model info"
      }
      title="Model info"
      data-testid="model-info-tab"
      tabIndex={tabIndex}
      onClick={onSelect}
      className={cn(
        "relative flex min-h-11 min-w-11 items-center justify-center rounded-md px-1.5 py-2 sm:px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue",
        selected
          ? "bg-adam-blue/20 text-adam-text-primary"
          : "text-adam-neutral-300 hover:bg-adam-neutral-800",
      )}
    >
      <Info className="h-4 w-4" aria-hidden="true" />
      <span className="ml-1 text-[11px] sm:text-xs">Info</span>
      {warningCount > 0 && (
        <span
          data-testid="model-info-badge"
          aria-hidden="true"
          className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 animate-pulse items-center justify-center rounded-full bg-amber-400 px-1 text-[11px] font-semibold text-black"
        >
          {warningCount}
        </span>
      )}
    </button>
  );
}
