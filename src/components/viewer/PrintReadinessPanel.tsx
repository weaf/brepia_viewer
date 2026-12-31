import { usePersistedOpen } from "@/hooks/usePersistedOpen";
import type { PrintReadiness } from "@/lib/printReadiness";

function formatMm(value: number): string {
  return value >= 100 ? value.toFixed(1) : value.toFixed(2);
}

/**
 * Pre-export print check, written conclusion-first: is the surface
 * watertight, and is there anything the user should do before printing?
 * Findings that need action are separated from usually-harmless notes,
 * and the raw statistics (size, pieces, volume, triangles) sit underneath
 * with a plain explanation of what each is good for. Whether the model
 * fits a particular printer is deliberately not judged here — size and
 * placement are adjusted in the slicer. Collapsible; collapsed by
 * default on mobile, choice persisted.
 */
export function PrintReadinessPanel({
  readiness,
  defaultOpen = true,
  colorCount = 0,
}: {
  readiness: PrintReadiness;
  defaultOpen?: boolean;
  colorCount?: number;
}) {
  const [x, y, z] = readiness.dimensionsMm;
  const [open, setOpen] = usePersistedOpen("brepia-print-readiness-open", defaultOpen);
  const actionIssues = readiness.warnings.filter(
    (issue) => issue.severity === "action",
  );
  const notes = readiness.warnings.filter((issue) => issue.severity === "note");

  const verdict =
    actionIssues.length > 0
      ? `${actionIssues.length} ${actionIssues.length === 1 ? "thing" : "things"} to check before printing`
      : "Ready to print ✓";
  const conclusion =
    actionIssues.length > 0
      ? `Check the ${actionIssues.length === 1 ? "point" : "points"} below before printing.`
      : `Ready to download. Actual size ${formatMm(x)} × ${formatMm(y)} × ${formatMm(z)} mm${colorCount > 1 ? `, ${colorCount} colors` : ", one color"}. Actual size is measured from the finished model, so it can differ a little from a width or height setting if the model adds a border or margin. The surface is closed, so a printer can tell inside from outside. No printer? Order print can send it to a print service instead.`;

  return (
    <details
      data-testid="print-readiness"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="group z-10 shrink-0 border-t border-brepia-overlay-border/15 bg-adam-neutral-800 text-xs text-adam-text-primary"
    >
      <summary className="flex min-h-10 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2 font-medium [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="shrink-0 text-adam-neutral-300 transition-transform group-open:rotate-90">▸</span>
        <span
          className={
            "break-words font-semibold " +
            (actionIssues.length > 0 ? "text-brepia-warning" : "text-brepia-success")
          }
        >
          {verdict}
        </span>
        {notes.length > 0 && actionIssues.length === 0 && (
          <span className="shrink-0 font-normal text-adam-neutral-300">
            {notes.length} {notes.length === 1 ? "note" : "notes"}
          </span>
        )}
        <span className="break-words font-normal text-adam-neutral-400">
          {formatMm(x)} × {formatMm(y)} × {formatMm(z)} mm
          {" "}({(x / 10).toFixed(1)} × {(y / 10).toFixed(1)} × {(z / 10).toFixed(1)} cm)
          {colorCount > 1 ? ` · ${colorCount} colors` : " · one color"}
        </span>
      </summary>
      <div className="space-y-2 px-3 pb-2.5">
        <p
          className={
            "leading-snug " +
            (actionIssues.length > 0 ? "text-brepia-warning-soft" : "text-brepia-success")
          }
        >
          {conclusion}
        </p>
        {actionIssues.length > 0 && (
          <ul className="space-y-1.5" role="alert">
            {actionIssues.map((issue) => (
              <li key={issue.id} className="leading-snug">
                <span className="font-semibold text-brepia-warning">{issue.title}. </span>
                <span className="text-adam-neutral-200">{issue.detail}</span>
              </li>
            ))}
          </ul>
        )}
        {notes.map((issue) => (
          <p key={issue.id} className="leading-snug text-adam-neutral-300">
            <span className="font-medium text-adam-text-primary">
              Usually harmless: {issue.title.charAt(0).toLowerCase() + issue.title.slice(1)}.{" "}
            </span>
            {issue.detail}
          </p>
        ))}
        <details className="border-t border-brepia-overlay-border/10 pt-1.5">
          <summary className="min-h-10 cursor-pointer py-1 font-medium text-adam-neutral-300">Technical details</summary>
        <dl className="space-y-0.5 text-adam-neutral-400">
          <div className="flex flex-wrap gap-x-1.5">
            <dt className="font-medium text-adam-neutral-300">Size</dt>
            <dd>
              Actual size {formatMm(x)} × {formatMm(y)} × {formatMm(z)} mm,
              measured from the finished model. It can differ from a width
              setting when the model adds a border or margin. Scale and
              placement are adjusted in your printer program.
            </dd>
          </div>
          <div className="flex flex-wrap gap-x-1.5">
            <dt className="font-medium text-adam-neutral-300">Surface</dt>
            <dd>
              {readiness.closed
                ? "Closed surface, as a printable model should be."
                : "Open surface — see above."}
            </dd>
          </div>
          <div className="flex flex-wrap gap-x-1.5">
            <dt className="font-medium text-adam-neutral-300">Pieces</dt>
            <dd>
              {readiness.bodyCount}{" "}
              {readiness.bodyCount === 1
                ? "separate piece in the file."
                : "separate pieces in the same file — check in the slicer that each one sits as intended."}
            </dd>
          </div>
          <div className="flex flex-wrap gap-x-1.5">
            <dt className="font-medium text-adam-neutral-300">Volume</dt>
            <dd>
              {readiness.volumeMm3 !== null
                ? `${readiness.volumeMm3.toLocaleString("en-US", { maximumFractionDigits: 1 })} mm³ of solid — only a rough hint of material use; walls and filling in your printer program decide the real amount.`
                : "Unknown while the surface is open."}
            </dd>
          </div>
          <div className="flex flex-wrap gap-x-1.5">
            <dt className="font-medium text-adam-neutral-300">Surface detail</dt>
            <dd>
              {readiness.triangleCount.toLocaleString("en-US")} small flat
              pieces make up the surface. More of them mean a larger file
              and slower preparation, not a better print by itself.
            </dd>
          </div>
        </dl>
        </details>
      </div>
    </details>
  );
}
