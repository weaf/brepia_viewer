import parseParameters from "@shared/parseParameters";
import {
  findStoredPrintEstimate,
  parameterHash,
  projectFilesHash,
  parsePrintEstimatesFile,
  toPrintEstimate,
  type PrintEstimate,
  type PrintEstimatesFile,
} from "@shared/printEstimate";
import {
  applyParameterSet,
  captureCustomizerValues,
} from "@/lib/openScadPresets";
import type { LocalModelRecord } from "@/services/localModelLibrary";

/**
 * Look up a pre-sliced print estimate for the current model state
 * (docs/print-services.md). An estimate is attached to an "Order
 * print" handoff only on an exact match:
 *
 * - the model is a built-in library model,
 * - its catalog revision is the one that was sliced (a changed model
 *   folder never inherits an old estimate),
 * - the source is the library source with only parameter values
 *   changed (hand-edited code is a different model), and
 * - the current parameter values hash to a sliced default/preset set.
 *
 * Anything else returns null and the print service slices the model
 * itself, as before. The estimates file is loaded lazily so it never
 * weighs down the gallery bundle.
 */
export async function loadPreSlicedEstimate(
  record: LocalModelRecord,
  estimatesFile?: PrintEstimatesFile | null,
): Promise<PrintEstimate | null> {
  if (
    record.origin !== "built-in" ||
    !record.sourceRepositoryId ||
    !record.sourcePath ||
    !record.sourceRevision ||
    !record.baseProject
  ) {
    return null;
  }
  const entrypoint = record.project.files.find(
    (file) => file.path === record.project.entrypointPath,
  );
  const baseEntrypoint = record.baseProject.files.find(
    (file) => file.path === record.baseProject?.entrypointPath,
  );
  if (!entrypoint || !baseEntrypoint) return null;

  // Dependency files must be the library's, untouched.
  const baseFiles = new Map(
    record.baseProject.files.map((file) => [file.path, file.content]),
  );
  if (baseFiles.size !== record.project.files.length) return null;
  for (const file of record.project.files) {
    if (file.path === entrypoint.path) continue;
    if (baseFiles.get(file.path) !== file.content) return null;
  }

  const values = captureCustomizerValues(entrypoint.content);
  // The current source must be exactly the library source with these
  // parameter values applied — no other edits. Both sides are rebuilt
  // through applyParameterSet so literal spelling ("20.0" vs "20")
  // cannot cause a false miss.
  const rebuilt = applyParameterSet(record.baseProject, values).project;
  const rebuiltEntrypoint = rebuilt.files.find(
    (file) => file.path === rebuilt.entrypointPath,
  );
  const normalised = applyParameterSet(record.project, values).project;
  const normalisedEntrypoint = normalised.files.find(
    (file) => file.path === normalised.entrypointPath,
  );
  if (
    !rebuiltEntrypoint ||
    !normalisedEntrypoint ||
    rebuiltEntrypoint.content !== normalisedEntrypoint.content
  ) {
    return null;
  }

  const file = estimatesFile ?? (await loadEstimatesFile());
  if (!file) return null;
  const modelId = `${record.sourceRepositoryId}:${record.sourcePath}`;
  const types: Record<string, string> = {};
  for (const parameter of parseParameters(baseEntrypoint.content)) {
    const vector = /^(.+)\[\d+\]$/.exec(parameter.name);
    if (vector) types[vector[1]] = "number[]";
    else types[parameter.name] = parameter.type ?? "number";
  }
  const stored = findStoredPrintEstimate(
    file,
    modelId,
    record.sourceRevision,
    await parameterHash(values, types),
    await projectFilesHash(record.baseProject.files),
  );
  return stored ? toPrintEstimate(file, modelId, stored) : null;
}

let estimatesFilePromise: Promise<PrintEstimatesFile | null> | null = null;

function loadEstimatesFile(): Promise<PrintEstimatesFile | null> {
  if (!estimatesFilePromise) {
    estimatesFilePromise = import("./printEstimates.json")
      .then((module) => parsePrintEstimatesFile(module.default))
      .catch(() => null);
  }
  return estimatesFilePromise;
}
