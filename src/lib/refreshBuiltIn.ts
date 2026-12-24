import type { OpenScadProject } from "@shared/openScadProject";
import { applyParameterSet, captureCustomizerValues, type SavedVariants } from "./openScadPresets";

/**
 * Changing a Customizer control edits the SCAD source, too. Replay just
 * those values on the new file only if they fully explain the local diff.
 * A hand-edited module or comment must never be replaced by a remote copy.
 */
export function refreshEntrySource(
  base: OpenScadProject,
  working: string,
  incoming: OpenScadProject,
): string {
  const source = (project: OpenScadProject) =>
    project.files.find((file) => file.path === project.entrypointPath)?.content;
  const original = source(base);
  const next = source(incoming);
  if (original === undefined || next === undefined) return working;
  if (original === working) return next;
  if (original === next) return working;

  try {
    const defaults = captureCustomizerValues(original);
    const values = captureCustomizerValues(working);
    const changes = Object.fromEntries(
      Object.entries(values).filter(([name, value]) => defaults[name] !== value),
    );
    // The control editor can consume blank lines before an assignment.
    // Presets can also reformat otherwise unchanged literals.
    const normalize = (code: string) => code.replace(/^[ \t]*\r?\n/gm, "");
    const explained = [changes, values].some((set) => {
      const replay = source(applyParameterSet(base, set).project);
      return replay !== undefined && normalize(replay) === normalize(working);
    });
    if (!explained) return working;
    const rebased = applyParameterSet(incoming, changes);
    if (rebased.skipped.length) return working;
    return source(rebased.project) ?? working;
  } catch {
    return working;
  }
}

/** Remote presets may change without a SCAD edit. Keep locally created or
 * edited variants; on older installs we lack a baseline, so prefer local. */
export function refreshVariants(
  base: SavedVariants | undefined,
  local: SavedVariants | undefined,
  remote: SavedVariants | undefined,
): SavedVariants | undefined {
  if (!remote || !local) return local ?? remote;
  const parameterSets = { ...remote.parameterSets };
  for (const [name, values] of Object.entries(local.parameterSets)) {
    if (JSON.stringify(base?.parameterSets[name]) !== JSON.stringify(values)) {
      parameterSets[name] = values;
    }
  }
  const activeName = local.activeName && Object.hasOwn(parameterSets, local.activeName)
    ? local.activeName : null;
  return { ...remote, parameterSets, activeName };
}
