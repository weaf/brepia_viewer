import type { Parameter } from "@shared/types";

/**
 * Structure for the parameter panel: Customizer groups, search filtering
 * and "changed from the original value" detection.
 *
 * The baseline is the model's original parameter set (the same
 * `originalParameters` the saved-variants feature captures when a model
 * is first opened), stored as OpenSCAD literal strings keyed by
 * parameter name, with vector parameters combined as a JSON array.
 * Comparing against it is what makes changed-marking and reset honest:
 * the parsed `defaultValue` always equals the current source value,
 * because parameter edits rewrite the source.
 */
export type ParameterBaseline = Record<string, string>;

export type ParameterGroup = {
  /** Group name from the source, "" for parameters before any group. */
  name: string;
  parameters: Parameter[];
};

/** Group parameters by their Customizer group, preserving source order. */
export function groupParameters(parameters: Parameter[]): ParameterGroup[] {
  const groups: ParameterGroup[] = [];
  for (const parameter of parameters) {
    const name = parameter.group?.trim() ?? "";
    const existing = groups.find((group) => group.name === name);
    if (existing) existing.parameters.push(parameter);
    else groups.push({ name, parameters: [parameter] });
  }
  return groups;
}

/**
 * How a parameter matches a search query: "name" when every word appears
 * in the display name, source name or group, "description" when it only
 * matches because of the description text, null when it does not match.
 */
export function parameterSearchMatch(
  parameter: Parameter,
  query: string,
): "name" | "description" | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "name";
  const nameHaystack = [
    parameter.displayName,
    parameter.name,
    parameter.group ?? "",
  ]
    .join(" ")
    .toLowerCase();
  if (words.every((word) => nameHaystack.includes(word))) return "name";
  const fullHaystack = `${nameHaystack} ${(parameter.description ?? "").toLowerCase()}`;
  return words.every((word) => fullHaystack.includes(word))
    ? "description"
    : null;
}

/**
 * Every search word must appear in the name, group or description.
 * Name/group matches come first (source order kept within each tier):
 * searching "diameter" should surface the diameter parameters before
 * unrelated ones whose description merely mentions a diameter.
 * Description matches stay included — they are how a parameter is found
 * by what it does — and the panel marks them as description matches.
 */
export function filterParameters(
  parameters: Parameter[],
  query: string,
): Parameter[] {
  if (!query.trim()) return parameters;
  const nameMatches: Parameter[] = [];
  const descriptionMatches: Parameter[] = [];
  for (const parameter of parameters) {
    const match = parameterSearchMatch(parameter, query);
    if (match === "name") nameMatches.push(parameter);
    else if (match === "description") descriptionMatches.push(parameter);
  }
  return [...nameMatches, ...descriptionMatches];
}

/**
 * Whether a clamp notice ("9999 is above the maximum 300") is stale after
 * the parameter value changed from outside the field — per-parameter
 * reset, applying a variant, restoring a history version. The notice
 * survives only the echo of the commit that produced it (the parent
 * handing back the clamped value); any other value means the warning no
 * longer describes what is shown and must be cleared.
 */
export function shouldClearClampNotice(
  previousValue: Parameter["value"],
  nextValue: Parameter["value"],
  lastCommittedValue: Parameter["value"] | undefined,
): boolean {
  const equal = (a: Parameter["value"] | undefined, b: Parameter["value"]) =>
    JSON.stringify(a) === JSON.stringify(b);
  if (equal(previousValue, nextValue)) return false;
  return !equal(lastCommittedValue, nextValue);
}

/**
 * The original value of one parameter from the baseline, converted back
 * to the parameter's type, or undefined when the baseline has no entry
 * (for example a parameter added by editing the source afterwards).
 */
export function baselineValueFor(
  parameter: Parameter,
  baseline: ParameterBaseline | undefined,
): Parameter["value"] | undefined {
  if (!baseline) return undefined;
  const part = /^(.+)\[(\d+)\]$/.exec(parameter.name);
  if (part) {
    const vector = baseline[part[1]];
    if (vector === undefined) return undefined;
    try {
      const values: unknown = JSON.parse(vector);
      if (!Array.isArray(values)) return undefined;
      const item: unknown = values[Number(part[2])];
      if (typeof item !== "number" || !Number.isFinite(item)) return undefined;
      return item;
    } catch {
      return undefined;
    }
  }
  const raw = baseline[parameter.name];
  if (raw === undefined) return undefined;
  switch (parameter.type) {
    case "number":
    case undefined: {
      const value = Number(raw);
      return Number.isFinite(value) ? value : undefined;
    }
    case "boolean":
      return raw === "true" ? true : raw === "false" ? false : undefined;
    case "string":
      return raw;
    default: {
      try {
        const values: unknown = JSON.parse(raw);
        return Array.isArray(values)
          ? (values as Parameter["value"])
          : undefined;
      } catch {
        return undefined;
      }
    }
  }
}

/** True when the current value differs from the original baseline. */
export function isParameterChanged(
  parameter: Parameter,
  baseline: ParameterBaseline | undefined,
): boolean {
  const original = baselineValueFor(parameter, baseline);
  if (original === undefined) return false;
  if (Array.isArray(original) || Array.isArray(parameter.value)) {
    return JSON.stringify(original) !== JSON.stringify(parameter.value);
  }
  if (typeof original === "number" && typeof parameter.value === "number") {
    return original !== parameter.value;
  }
  return String(original) !== String(parameter.value);
}
