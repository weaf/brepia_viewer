import type { PrintReadiness } from "@/lib/printReadiness";

function formatMm(value: number): string {
  return value >= 100 ? value.toFixed(1) : value.toFixed(2);
}

/** Pre-export geometry summary; shown whenever color geometry is available. */
export function PrintReadinessPanel({ readiness }: { readiness: PrintReadiness }) {
  const [x, y, z] = readiness.dimensionsMm;
  return (
    <section
      data-testid="print-readiness"
      aria-label="Print readiness"
      className="z-10 shrink-0 border-t border-white/15 bg-adam-neutral-800 px-3 py-1.5 text-xs text-adam-text-primary"
    >
      <div className="flex items-center gap-x-4 overflow-x-auto whitespace-nowrap">
        <span className="font-medium">Print readiness</span>
        <span>
          {formatMm(x)} × {formatMm(y)} × {formatMm(z)} mm
        </span>
        <span>{readiness.triangleCount.toLocaleString()} triangles</span>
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
        <ul className="mt-0.5 flex gap-x-4 overflow-x-auto whitespace-nowrap text-amber-300" role="alert">
          {readiness.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
