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

/** Groups the source itself calls hidden: advanced, not for beginners. */
export function isHiddenGroup(name: string): boolean {
  return /^hidden\b/i.test(name.trim());
}

function normalizeToken(text: string): string {
  return text.toLocaleLowerCase().replace(/[^a-z0-9]+/g, "");
}

/**
 * Groups that clearly belong to a choice that is not selected — for
 * example "Spider-Man graphics" while Theme = Unicorn. Derived only
 * from exact option values/labels appearing in the group name; when
 * nothing matches exactly, nothing is guessed and the group stays.
 */
export function irrelevantGroupNames(parameters: Parameter[]): Set<string> {
  const irrelevant = new Set<string>();
  const groups = [...new Set(parameters.map((p) => p.group?.trim() ?? ""))].filter(Boolean);
  for (const parameter of parameters) {
    if (!parameter.options?.length) continue;
    const selected = normalizeToken(String(parameter.value));
    const others = parameter.options
      .map((option) => normalizeToken(String(option.label ?? option.value)))
      .filter((token) => token && token !== selected);
    for (const group of groups) {
      // A model's primary customization (its text/name or size) is
      // never "not needed", even when a preset choice is selected:
      // the beginner must always be able to find their own words.
      if (/\b(text|name|message|label|title|size|dimensions?)\b/i.test(group)) continue;
      const groupToken = normalizeToken(group);
      if (groupToken.includes(selected)) continue;
      if (others.some((token) => token.length >= 3 && groupToken.includes(token))) {
        irrelevant.add(group);
      }
    }
  }
  return irrelevant;
}

/**
 * Fields that cannot change anything right now, with the reason in plain
 * English. Only two patterns that are unambiguous from the names:
 * manual size fields while an auto-size switch is on, and color fields
 * while a theme palette switch is on.
 */
export function inactiveParameterReason(
  parameter: Parameter,
  parameters: Parameter[],
): string | null {
  const name = `${parameter.name} ${parameter.displayName}`.toLocaleLowerCase();
  const switchOn = (pattern: RegExp) =>
    parameters.some(
      (candidate) =>
        candidate.value === true &&
        pattern.test(`${candidate.name} ${candidate.displayName}`.toLocaleLowerCase()),
    );
  if (/manual.*(width|height|size)/.test(name) && switchOn(/auto.*size/)) {
    return "Auto size is on, so this field has no effect. Turn Auto size off to set the size yourself.";
  }
  if (/colou?r/.test(name) && switchOn(/theme.*palette|use.*palette/)) {
    return "The theme palette is on, so this color has no effect. Turn the palette off to pick colors yourself.";
  }
  return null;
}


const PRIMARY_TEXT = /\b(text|name|message|label|title|words?)\b/i;
const PRIMARY_SIZE = /\b(width|height|depth|diameter|length|size)\b/i;
const NOT_PRIMARY = /\b(font|file|path|colou?r|thickness|layer|resolution|quality|spacing|margin|padding|border|radius|offset)\b/i;

function parameterWords(parameter: Parameter): string {
  return `${parameter.name} ${parameter.displayName} ${parameter.group ?? ""}`
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ");
}

/**
 * The model's primary customization: its text/name/message (including
 * a choice that switches to custom text) and its main size. Derived
 * only from parameter names/groups — conditions are never guessed.
 */
export function isPrimaryParameter(parameter: Parameter): boolean {
  const words = parameterWords(parameter);
  if (NOT_PRIMARY.test(words)) return false;
  if (/\b(gallery|style|theme)\b/i.test(words) && parameter.options?.length) {
    return true;
  }
  if (PRIMARY_TEXT.test(words)) {
    // Free-text fields and choices about the text are primary; other
    // types mentioning text (sizes, toggles) are not.
    return parameter.type === "string" || Boolean(parameter.options?.length);
  }
  if (PRIMARY_SIZE.test(words)) {
    return parameter.type === "number" || parameter.type === undefined;
  }
  return false;
}

export interface OrganizedParameterGroups {
  /** "Main settings", always first and open by default. */
  main: ParameterGroup;
  /** Ordinary groups after Main settings. */
  rest: ParameterGroup[];
  /** Hidden / not-needed-for-current-choices groups, behind a toggle. */
  advanced: ParameterGroup[];
}

/**
 * Every model gets a "Main settings" group first. When the source
 * already declares one it is used as-is; otherwise the primary
 * text/name/size parameters are gathered into one (wherever their
 * source groups put them, including groups that would otherwise be
 * classified as not needed), and when a model has neither, its first
 * ordinary group is promoted so the panel always starts the same way.
 */
export function organizeParameterGroups(
  parameters: Parameter[],
): OrganizedParameterGroups {
  const irrelevant = irrelevantGroupNames(parameters);
  const all = groupParameters(parameters);
  const declared = all.find((group) => /^main settings$/i.test(group.name.trim()));
  let main: ParameterGroup;
  let consumed = new Set<Parameter>();
  const byIntent = (list: Parameter[]) => [...list].sort((a, b) => {
    const rank = (parameter: Parameter) =>
      PRIMARY_TEXT.test(parameterWords(parameter)) && (parameter.type === "string" || parameter.options?.length) ? 0
      : PRIMARY_SIZE.test(parameterWords(parameter)) ? 2 : 1;
    return rank(a) - rank(b);
  });
  if (declared) {
    main = { ...declared, parameters: byIntent(declared.parameters) };
    consumed = new Set(declared.parameters);
  } else {
    const primary = parameters.filter(isPrimaryParameter).slice(0, 8);
    if (primary.length > 0) {
      main = { name: "Main settings", parameters: byIntent(primary) };
      consumed = new Set(primary);
    } else {
      const first =
        all.find((group) => group.name && !isHiddenGroup(group.name) && !irrelevant.has(group.name)) ??
        all[0] ?? { name: "", parameters: [] };
      main = { name: "Main settings", parameters: first.parameters };
      consumed = new Set(first.parameters);
    }
  }
  const rest: ParameterGroup[] = [];
  const advanced: ParameterGroup[] = [];
  for (const group of all) {
    if (group === declared) continue;
    const remaining = group.parameters.filter((parameter) => !consumed.has(parameter));
    if (remaining.length === 0) continue;
    const entry = { name: group.name || "General", parameters: remaining };
    if (isHiddenGroup(group.name) || irrelevant.has(group.name)) advanced.push(entry);
    else rest.push(entry);
  }
  return { main, rest, advanced };
}

export interface ChangedSettingSummary {
  label: string;
  value: string;
}

/**
 * Changed settings in plain words for the order confirmation: the
 * customized text/name first (that is what a beginner wants to
 * double-check), then the rest in source order.
 */
export function changedSettingsSummary(
  parameters: Parameter[],
  baseline: ParameterBaseline | undefined,
  formatValue: (parameter: Parameter) => string,
): ChangedSettingSummary[] {
  const changed = parameters.filter((parameter) =>
    isParameterChanged(parameter, baseline),
  );
  const textFirst = [
    ...changed.filter((parameter) => PRIMARY_TEXT.test(parameterWords(parameter))),
    ...changed.filter((parameter) => !PRIMARY_TEXT.test(parameterWords(parameter))),
  ];
  return textFirst.map((parameter) => ({
    label: parameter.displayName,
    value: formatValue(parameter),
  }));
}
