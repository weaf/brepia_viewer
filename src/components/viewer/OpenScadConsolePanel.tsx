import { useEffect, useRef, useState } from "react";
import type {
  OpenScadConsoleEntry,
  OpenScadConsoleLevel,
  OpenScadConsoleLog,
} from "@/lib/openScadConsole";

const LEVEL_LABELS: Record<OpenScadConsoleLevel, string> = {
  echo: "Echo",
  warning: "Warning",
  error: "Error",
  info: "Info",
};

const LEVEL_CLASSES: Record<OpenScadConsoleLevel, string> = {
  echo: "text-adam-text-primary",
  warning: "text-brepia-warning",
  error: "text-brepia-danger",
  info: "text-adam-neutral-300",
};

function countLabel(entries: OpenScadConsoleEntry[]): string {
  const counts = new Map<OpenScadConsoleLevel, number>();
  for (const entry of entries) {
    counts.set(entry.level, (counts.get(entry.level) ?? 0) + 1);
  }
  const parts: string[] = [];
  const add = (level: OpenScadConsoleLevel, singular: string, plural: string) => {
    const count = counts.get(level) ?? 0;
    if (count > 0) parts.push(`${count} ${count === 1 ? singular : plural}`);
  };
  add("error", "error", "errors");
  add("warning", "warning", "warnings");
  add("echo", "echo", "echoes");
  add("info", "message", "messages");
  return parts.join(" · ");
}

/**
 * Collapsible OpenSCAD console under the preview: `echo()` output, warnings
 * and errors from the latest compile. The log is replaced (cleared) on every
 * render by the caller. Panels with warnings or errors open automatically so
 * problems are not hidden; echo-only output stays collapsed until asked for.
 * Renders nothing when the latest compile produced no console output.
 */
export function OpenScadConsolePanel({ log }: { log: OpenScadConsoleLog }) {
  const { entries, truncatedCount } = log;
  const hasProblems = entries.some(
    (entry) => entry.level === "warning" || entry.level === "error",
  );
  const [open, setOpen] = useState(hasProblems);

  // Open when problems first appear. If the user collapses the panel while
  // warnings persist across recompiles (e.g. dragging a parameter slider),
  // it stays collapsed until the problems clear and come back.
  const hadProblemsRef = useRef(hasProblems);
  useEffect(() => {
    if (hasProblems && !hadProblemsRef.current) setOpen(true);
    hadProblemsRef.current = hasProblems;
  }, [log, hasProblems]);

  if (entries.length === 0) return null;

  return (
    <details
      data-testid="openscad-console"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="group z-10 shrink-0 border-t border-brepia-overlay-border/15 bg-adam-neutral-800 text-adam-text-primary"
    >
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="shrink-0 text-adam-neutral-300 transition-transform group-open:rotate-90">▸</span>
        <span className="shrink-0">Technical details</span>
        <span className={hasProblems ? "font-semibold text-brepia-warning" : "text-adam-neutral-300"}>
          {hasProblems
            ? `${countLabel(entries)} — needs attention`
            : `${countLabel(entries)} — no action needed`}
        </span>
      </summary>
      <p className="px-3 pt-1 text-xs leading-snug text-adam-neutral-400">
        {hasProblems
          ? "Warnings and errors from building the model. They can mean part of the model was skipped or changed — read them before printing."
          : "Notes the model printed while building (echo output). Nothing here needs action; they are only useful if you are editing the model."}
      </p>
      <div
        role="log"
        aria-label="OpenSCAD console output from the latest compile"
        className="max-h-48 overflow-y-auto px-3 pb-3"
      >
        <ul className="space-y-1 font-mono text-xs leading-relaxed">
          {entries.map((entry, index) => (
            <li
              key={index}
              className={`break-words ${LEVEL_CLASSES[entry.level]}`}
            >
              <span className="sr-only">{`${LEVEL_LABELS[entry.level]}: `}</span>
              {entry.prefix && (
                <span aria-hidden="true" className="text-adam-neutral-400">
                  {`${entry.prefix}: `}
                </span>
              )}
              {entry.text}
            </li>
          ))}
        </ul>
        {truncatedCount > 0 && (
          <p className="mt-2 text-xs text-adam-neutral-300" role="status">
            {`${truncatedCount.toLocaleString("en-US")} more console ${truncatedCount === 1 ? "line" : "lines"} not shown.`}
          </p>
        )}
      </div>
    </details>
  );
}
