import { usePersistedOpen } from "@/hooks/usePersistedOpen";
import type { PrintReadiness } from "@/lib/printReadiness";

function formatMm(value: number): string {
  return value >= 100 ? value.toFixed(1) : value.toFixed(2);
}

/**
 * Pre-export geometry summary. Collapsible: the summary row always shows
 * dimensions and triangle count; details expand on demand. Collapsed by
 * default on mobile (defaultOpen=false), choice persisted.
 */
export function PrintReadinessPanel({
  readiness,
  defaultOpen = true,
}: {
  readiness: PrintReadiness;
  defaultOpen?: boolean;
}) {
  const [x, y, z] = readiness.dimensionsMm;
  const [open, setOpen] = usePersistedOpen("brepia-print-readiness-open", defaultOpen);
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
          {formatMm(x)} × {formatMm(y)} × {formatMm(z)} mm · {readiness.triangleCount.toLocaleString()} triangles
        </span>
        {readiness.warnings.length > 0 && (
          <span className="shrink-0 text-amber-300">
            {readiness.warnings.length} {readiness.warnings.length === 1 ? "warning" : "warnings"}
          </span>
        )}
      </summary>
      <div className="space-y-1 px-3 pb-2">
        <div className="flex flex-wrap gap-x-4 gap-y-0.5">
          <span>
            {readiness.volumeMm3 !== null
              ? `${readiness.volumeMm3.toLocaleString(undefined, { maximumFractionDigits: 1 })} mm³`
              : "volume unknown (open mesh)"}
          </span>
          <span>{readiness.closed ? "Closed mesh" : "Open mesh"}</span>
          <span>
            {readiness.bodyCount} {readiness.bodyCount === 1 ? "body" : "bodies"}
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
