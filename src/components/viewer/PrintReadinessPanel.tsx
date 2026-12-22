import { useEffect, useState } from "react";
import { usePersistedOpen } from "@/hooks/usePersistedOpen";
import {
  assessBedFit,
  printBedById,
  PRINT_BED_PRESETS,
  type PrintReadiness,
} from "@/lib/printReadiness";

function formatMm(value: number): string {
  return value >= 100 ? value.toFixed(1) : value.toFixed(2);
}

const BED_STORAGE_KEY = "brepia-print-bed";

function loadBedId(): string {
  try {
    return printBedById(window.localStorage.getItem(BED_STORAGE_KEY)).id;
  } catch {
    return printBedById(null).id;
  }
}

/**
 * Pre-export geometry summary. Collapsible: the summary row always shows
 * dimensions and triangle count; details expand on demand. Collapsed by
 * default on mobile (defaultOpen=false), choice persisted.
 *
 * Includes an honest print-bed fit check against a selectable bed size
 * (remembered on the device): a model larger than the bed warns in the
 * summary count and in the details instead of getting a calm summary.
 */
export function PrintReadinessPanel({
  readiness,
  defaultOpen = true,
  onBedWarningChange,
}: {
  readiness: PrintReadiness;
  defaultOpen?: boolean;
  /** Reports 1 while the model does not fit the chosen bed, else 0. */
  onBedWarningChange?: (count: number) => void;
}) {
  const [x, y, z] = readiness.dimensionsMm;
  const [open, setOpen] = usePersistedOpen("brepia-print-readiness-open", defaultOpen);
  const [bedId, setBedId] = useState(loadBedId);
  const bed = printBedById(bedId);
  const bedFit = assessBedFit(readiness.dimensionsMm, bed);
  const warningCount = readiness.warnings.length + (bedFit.fits ? 0 : 1);

  useEffect(() => {
    onBedWarningChange?.(bedFit.fits ? 0 : 1);
  }, [bedFit.fits, onBedWarningChange]);
  return (
    <details
      data-testid="print-readiness"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="group z-10 shrink-0 border-t border-white/15 bg-adam-neutral-800 text-xs text-adam-text-primary"
    >
      <summary className="flex min-h-10 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2 font-medium [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="shrink-0 text-adam-neutral-300 transition-transform group-open:rotate-90">▸</span>
        <span className="shrink-0">Print readiness</span>
        <span className="break-words font-normal text-adam-neutral-300">
          {formatMm(x)} × {formatMm(y)} × {formatMm(z)} mm · {readiness.triangleCount.toLocaleString("en-US")} triangles
        </span>
        {!bedFit.fits && (
          <span className="shrink-0 font-semibold text-amber-300">
            {bedFit.fitsRotated ? "Rotate to fit bed" : "Too large for bed"}
          </span>
        )}
        {warningCount > 0 && (
          <span className="shrink-0 text-amber-300">
            {warningCount} {warningCount === 1 ? "warning" : "warnings"}
          </span>
        )}
      </summary>
      <div className="space-y-1.5 px-3 pb-2">
        <div className="flex flex-wrap gap-x-4 gap-y-0.5">
          <span>
            {readiness.volumeMm3 !== null
              ? `${readiness.volumeMm3.toLocaleString("en-US", { maximumFractionDigits: 1 })} mm³`
              : "volume unknown (open mesh)"}
          </span>
          <span>{readiness.closed ? "Closed mesh" : "Open mesh"}</span>
          <span>
            {readiness.bodyCount} {readiness.bodyCount === 1 ? "body" : "bodies"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <label htmlFor="print-bed-size" className="text-adam-neutral-300">
            Print bed
          </label>
          <select
            id="print-bed-size"
            aria-label="Print bed size"
            value={bed.id}
            onChange={(event) => {
              const next = printBedById(event.target.value);
              setBedId(next.id);
              try {
                window.localStorage.setItem(BED_STORAGE_KEY, next.id);
              } catch {
                // Choice still applies for this session.
              }
            }}
            className="min-h-9 rounded-md border border-adam-neutral-700 bg-adam-neutral-900 px-2 text-xs text-adam-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
          >
            {PRINT_BED_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
          <span
            role={bedFit.fits ? undefined : "alert"}
            data-testid="print-bed-fit"
            className={
              "min-w-0 break-words leading-snug " +
              (bedFit.fits ? "text-emerald-300" : "font-medium text-amber-300")
            }
          >
            {bedFit.message}
          </span>
        </div>
        {readiness.warnings.length > 0 && (
          <ul className="space-y-0.5 text-amber-300" role="alert">
            {readiness.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
