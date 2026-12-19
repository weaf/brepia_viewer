import parseParameters from "@shared/parseParameters";
import type { Parameter } from "@shared/types";
import { updateParameter } from "@/lib/utils";
import { validateParameterValue } from "@/utils/parameterUtils";
import type { LinkParameterValue } from "./modelDeepLinks";

function valueMatchesParameter(
  parameter: Parameter,
  value: LinkParameterValue,
): boolean {
  if (!parameter.type) return typeof value === typeof parameter.value || Array.isArray(value) === Array.isArray(parameter.value);
  switch (parameter.type) {
    case "number":
      return typeof value === "number";
    case "string":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    case "number[]":
      return Array.isArray(value) && value.every((item) => typeof item === "number");
    case "string[]":
      return Array.isArray(value) && value.every((item) => typeof item === "string");
    case "boolean[]":
      return Array.isArray(value) && value.every((item) => typeof item === "boolean");
  }
}

/**
 * Apply validated share-link parameter values to SCAD source. Unknown or
 * type-mismatched parameters are skipped and reported, never guessed.
 * Resetting to defaults is just opening the model without `params`.
 */
export function applyLinkParameters(
  code: string,
  values: Record<string, LinkParameterValue>,
): { code: string; applied: string[]; skipped: string[] } {
  const parameters = new Map(parseParameters(code).map((parameter) => [parameter.name, parameter]));
  const applied: string[] = [];
  const skipped: string[] = [];
  let nextCode = code;
  for (const [name, value] of Object.entries(values)) {
    const parameter = parameters.get(name);
    if (!parameter || !valueMatchesParameter(parameter, value)) {
      skipped.push(name);
      continue;
    }
    const safeValue =
      !parameter.type || parameter.type === "number"
        ? validateParameterValue(parameter, value as Parameter["value"])
        : value;
    nextCode = updateParameter(nextCode, {
      ...parameter,
      value: safeValue as Parameter["value"],
    });
    applied.push(name);
  }
  return { code: nextCode, applied, skipped };
}
