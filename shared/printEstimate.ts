/**
 * Pre-sliced print estimates for built-in models at their default
 * parameters and each Customizer preset (docs/print-services.md).
 *
 * `scripts/generate-print-estimates.mjs` slices every built-in model
 * offline with the same printer/process/filament profile the print
 * service quotes with, and writes `src/lib/printEstimates.json`. At
 * "Order print" time Brepia looks the current parameter values up in
 * that file; only an exact match (same model revision, same parameter
 * hash) attaches a `printEstimate` to the handoff, so the service can
 * price the model immediately instead of slicing it in the visitor's
 * browser. Changed parameters simply carry no estimate and the service
 * slices as before. Prices are never stored here — grams and seconds
 * only; the service applies its own per-kg and per-hour rates.
 *
 * This module is shared between the app and the generator script so the
 * parameter hash can never drift between the two sides.
 */

/** One filament's share of a pre-sliced estimate. */
export interface PrintEstimateFilament {
  /** `#RRGGBB`, uppercase. */
  colorHex: string;
  grams: number;
}

/**
 * The `printEstimate` field of a print-service handoff (protocol v1,
 * optional and backward compatible). A service validates it and only
 * uses it when the values are plausible for the file it received;
 * otherwise it slices the model itself.
 */
export interface PrintEstimate {
  version: 1;
  source: "pre-sliced";
  /** `<repositoryId>:<path>` of the built-in model. */
  modelId: string;
  /** Preset the estimate was sliced at; absent for default parameters. */
  presetName?: string;
  /** SHA-256 of the canonical parameter values (see parameterHash). */
  parameterHash: string;
  dimensionsMm: { x: number; y: number; z: number };
  printTimeSeconds: number;
  filaments: PrintEstimateFilament[];
  /** Prime-tower/purge grams, already included in `filaments`. */
  primeTowerGrams?: number;
  profile: { printer: string; material: string };
}

/** One stored estimate inside printEstimates.json. */
export interface StoredPrintEstimate {
  presetName?: string;
  parameterHash: string;
  dimensionsMm: { x: number; y: number; z: number };
  printTimeSeconds: number;
  filaments: PrintEstimateFilament[];
  primeTowerGrams?: number;
}

export interface StoredPrintEstimateModel {
  /** Blob SHA of the model's entry file when it was sliced. */
  sourceSha: string;
  /**
   * Catalog fingerprint of the model's folder plus shared root files
   * (the same revision the thumbnail cache keys on). Any change in the
   * folder — source, preset, dependency — changes it, so a stale
   * estimate can never match a changed model.
   */
  sourceRevision: string;
  /**
   * SHA-256 of the project files that were sliced (entry + relative
   * dependencies). Covers dependencies outside the model folder,
   * which the catalog fingerprint cannot see.
   */
  projectHash?: string;
  estimates: StoredPrintEstimate[];
}

export interface PrintEstimateFailure {
  modelId: string;
  presetName?: string;
  reason: string;
}

export interface PrintEstimatesFile {
  version: 1;
  generatedAt: string;
  /** Git tree SHA of the catalog the estimates were generated from. */
  catalogTreeSha: string;
  profile: { printer: string; material: string };
  /** Hash of the generator profile/settings; reuse requires a match. */
  profileHash?: string;
  models: Record<string, StoredPrintEstimateModel>;
  failures: PrintEstimateFailure[];
}

/**
 * Canonical form of a parameter set for hashing: sorted by name, with
 * numeric literals normalised (`"100.0"` and `"100"` are the same
 * parameter value however the preset file or the source spelled it)
 * and JSON arrays re-serialised without spacing. Values are the string
 * form captureCustomizerValues / preset parsing produce.
 */
export function canonicalParameterEntries(
  values: Record<string, string>,
  types: Record<string, string> = {},
): [string, string, string][] {
  return Object.entries(values)
    .map(([name, value]): [string, string, string] => [
      name,
      types[name] ?? "",
      canonicalValue(value, types[name]),
    ])
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
}

function canonicalValue(value: string, type: string | undefined): string {
  // String parameters hash verbatim: "100.0" as sign text is not the
  // number 100. Other types tolerate spelling and spacing variants.
  if (type === "string") return value;
  const trimmed = value.trim();
  if (trimmed === "true" || trimmed === "false") return trimmed;
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric)) return String(numeric);
  }
  if (trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return JSON.stringify(parsed);
    } catch {
      // Not JSON after all; hash the literal text.
    }
  }
  return trimmed;
}

/**
 * SHA-256 (hex) of the canonical parameter set. `types` (Customizer
 * parameter types by name) keeps a string parameter's text distinct
 * from a numeric parameter's value.
 */
export async function parameterHash(
  values: Record<string, string>,
  types: Record<string, string> = {},
): Promise<string> {
  const canonical = JSON.stringify(canonicalParameterEntries(values, types));
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveFinite(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= max;
}

function parseStoredEstimate(value: unknown): StoredPrintEstimate | null {
  if (!isRecord(value)) return null;
  if (typeof value.parameterHash !== "string" || !/^[a-f0-9]{64}$/.test(value.parameterHash)) {
    return null;
  }
  if (
    value.presetName !== undefined &&
    (typeof value.presetName !== "string" || value.presetName.length > 200)
  ) {
    return null;
  }
  if (!isRecord(value.dimensionsMm)) return null;
  const { x, y, z } = value.dimensionsMm;
  if (!isPositiveFinite(x, 10_000) || !isPositiveFinite(y, 10_000) || !isPositiveFinite(z, 10_000)) {
    return null;
  }
  // A week of printing is the sanity ceiling; anything beyond is corrupt.
  if (!isPositiveFinite(value.printTimeSeconds, 7 * 24 * 3600)) return null;
  if (!Array.isArray(value.filaments) || value.filaments.length === 0 || value.filaments.length > 256) {
    return null;
  }
  const filaments: PrintEstimateFilament[] = [];
  for (const filament of value.filaments) {
    if (!isRecord(filament)) return null;
    if (typeof filament.colorHex !== "string" || !/^#[0-9A-F]{6}$/.test(filament.colorHex)) {
      return null;
    }
    if (!isPositiveFinite(filament.grams, 100_000)) return null;
    filaments.push({ colorHex: filament.colorHex, grams: filament.grams });
  }
  if (
    value.primeTowerGrams !== undefined &&
    !(typeof value.primeTowerGrams === "number" &&
      Number.isFinite(value.primeTowerGrams) &&
      value.primeTowerGrams >= 0 &&
      value.primeTowerGrams <= 100_000)
  ) {
    return null;
  }
  return {
    ...(typeof value.presetName === "string" ? { presetName: value.presetName } : {}),
    parameterHash: value.parameterHash,
    dimensionsMm: { x, y, z },
    printTimeSeconds: value.printTimeSeconds,
    filaments,
    ...(typeof value.primeTowerGrams === "number"
      ? { primeTowerGrams: value.primeTowerGrams }
      : {}),
  };
}

/**
 * Validate printEstimates.json before trusting any of it. A malformed
 * file yields null (no estimates, the service slices); a malformed
 * entry drops only that entry.
 */
export function parsePrintEstimatesFile(value: unknown): PrintEstimatesFile | null {
  if (!isRecord(value) || value.version !== 1) return null;
  if (typeof value.generatedAt !== "string" || typeof value.catalogTreeSha !== "string") {
    return null;
  }
  if (
    !isRecord(value.profile) ||
    typeof value.profile.printer !== "string" ||
    typeof value.profile.material !== "string"
  ) {
    return null;
  }
  if (!isRecord(value.models)) return null;
  const models: Record<string, StoredPrintEstimateModel> = {};
  for (const [modelId, rawModel] of Object.entries(value.models)) {
    if (!isRecord(rawModel)) continue;
    if (typeof rawModel.sourceSha !== "string" || typeof rawModel.sourceRevision !== "string") {
      continue;
    }
    if (!Array.isArray(rawModel.estimates)) continue;
    const estimates = rawModel.estimates
      .map(parseStoredEstimate)
      .filter((estimate): estimate is StoredPrintEstimate => estimate !== null);
    if (estimates.length === 0) continue;
    models[modelId] = {
      sourceSha: rawModel.sourceSha,
      sourceRevision: rawModel.sourceRevision,
      ...(typeof rawModel.projectHash === "string"
        ? { projectHash: rawModel.projectHash }
        : {}),
      estimates,
    };
  }
  const failures: PrintEstimateFailure[] = [];
  if (Array.isArray(value.failures)) {
    for (const failure of value.failures) {
      if (
        isRecord(failure) &&
        typeof failure.modelId === "string" &&
        typeof failure.reason === "string"
      ) {
        failures.push({
          modelId: failure.modelId,
          ...(typeof failure.presetName === "string"
            ? { presetName: failure.presetName }
            : {}),
          reason: failure.reason,
        });
      }
    }
  }
  return {
    version: 1,
    generatedAt: value.generatedAt,
    catalogTreeSha: value.catalogTreeSha,
    profile: { printer: value.profile.printer, material: value.profile.material },
    ...(typeof value.profileHash === "string"
      ? { profileHash: value.profileHash }
      : {}),
    models,
    failures,
  };
}

/**
 * The stored estimate for exactly this model revision and parameter
 * set, or null. The revision must match what was sliced — a changed
 * model folder never inherits an old estimate.
 */
export function findStoredPrintEstimate(
  file: PrintEstimatesFile,
  modelId: string,
  sourceRevision: string | undefined,
  hash: string,
  projectHash?: string,
): StoredPrintEstimate | null {
  if (!sourceRevision) return null;
  const model = file.models[modelId];
  if (!model || model.sourceRevision !== sourceRevision) return null;
  if (model.projectHash && model.projectHash !== projectHash) return null;
  return model.estimates.find((estimate) => estimate.parameterHash === hash) ?? null;
}

/** Build the protocol object for a stored estimate that matched. */
export function toPrintEstimate(
  file: PrintEstimatesFile,
  modelId: string,
  stored: StoredPrintEstimate,
): PrintEstimate {
  return {
    version: 1,
    source: "pre-sliced",
    modelId,
    ...(stored.presetName ? { presetName: stored.presetName } : {}),
    parameterHash: stored.parameterHash,
    dimensionsMm: stored.dimensionsMm,
    printTimeSeconds: stored.printTimeSeconds,
    filaments: stored.filaments,
    ...(stored.primeTowerGrams !== undefined
      ? { primeTowerGrams: stored.primeTowerGrams }
      : {}),
    profile: file.profile,
  };
}

/** SHA-256 (hex) of a project file set, path + content, order-free. */
export async function projectFilesHash(
  files: readonly { path: string; content: string }[],
): Promise<string> {
  const canonical = JSON.stringify(
    files
      .map((file): [string, string] => [file.path, file.content])
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
  );
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
