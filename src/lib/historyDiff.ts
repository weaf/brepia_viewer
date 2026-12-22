import type { ProjectSnapshot } from "@/lib/projectHistory";

/** How this version differs from the current parameter values. */
export function historyDiffSummary(
  snapshot: ProjectSnapshot,
  currentParameters: Record<string, string>,
): string {
  const names = [
    ...Object.keys(snapshot.parameters),
    ...Object.keys(currentParameters).filter(
      (name) => !(name in snapshot.parameters),
    ),
  ];
  const differing = names.filter(
    (name) => snapshot.parameters[name] !== currentParameters[name],
  );
  if (!names.length) return "No parameters";
  if (!differing.length) return "Same parameter values as now";
  const shown = differing.slice(0, 3).join(", ");
  const rest = differing.length > 3 ? ` +${differing.length - 3} more` : "";
  return `${differing.length} parameter${differing.length === 1 ? " differs" : "s differ"} from now: ${shown}${rest}`;
}

