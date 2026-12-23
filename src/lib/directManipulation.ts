import type { Parameter } from "@shared/types";
import { parameterUnit } from "./parameterPresentation";

/**
 * Direct-manipulation handles: drag a handle on the model to change a
 * main dimension. A parameter only gets a handle when it can be
 * identified safely as the model's overall width/diameter, height, or
 * depth/length — a numeric millimetre parameter with a declared range
 * whose name is (optionally prefixed by overall/total/model) exactly
 * that dimension. Anything ambiguous (branch_width, wall_thickness,
 * slot_clearance…) gets no handle; a mapping is never guessed.
 */

export type DimensionAxis = "x" | "y" | "z";

export type DimensionHandle = {
  parameter: Parameter;
  axis: DimensionAxis;
  /** Current value in mm. */
  value: number;
  min: number;
  max: number;
  step: number;
};

const AXIS_WORDS: Record<string, DimensionAxis> = {
  width: "x",
  diameter: "x",
  height: "z",
  depth: "y",
  length: "y",
};

const SAFE_PREFIXES = new Set(["overall", "total", "model", "outer"]);

function nameTokens(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
}

/** The axis a parameter safely represents, or null when unsure. */
export function dimensionAxisForParameter(param: Parameter): DimensionAxis | null {
  if (param.type !== "number" && param.type !== undefined) return null;
  if (typeof param.value !== "number" || !Number.isFinite(param.value)) return null;
  const { min, max } = param.range ?? {};
  if (!Number.isFinite(min) || !Number.isFinite(max) || min! >= max!) return null;
  if (parameterUnit(param) !== "mm") return null;
  // The variable name is the author's identifier; the display name can
  // be prose. Require the name itself to be unambiguous.
  const tokens = nameTokens(param.name).filter((token) => token !== "mm");
  const dimension = tokens[tokens.length - 1];
  const prefix = tokens.slice(0, -1);
  if (!dimension || !(dimension in AXIS_WORDS)) return null;
  if (!prefix.every((token) => SAFE_PREFIXES.has(token))) return null;
  return AXIS_WORDS[dimension];
}

/** At most one handle per axis; the first safe parameter wins. */
export function dimensionHandles(parameters: Parameter[]): DimensionHandle[] {
  const handles: DimensionHandle[] = [];
  const usedAxes = new Set<DimensionAxis>();
  for (const parameter of parameters) {
    const axis = dimensionAxisForParameter(parameter);
    if (!axis || usedAxes.has(axis)) continue;
    usedAxes.add(axis);
    const { min, max, step } = parameter.range!;
    handles.push({
      parameter,
      axis,
      value: parameter.value as number,
      min: min!,
      max: max!,
      step: step && Number.isFinite(step) && step > 0 ? step : 1,
    });
  }
  return handles;
}

/** Clamp to the declared range and snap to the parameter's step. */
export function clampDimensionValue(handle: DimensionHandle, value: number): number {
  const clamped = Math.min(handle.max, Math.max(handle.min, value));
  const snapped =
    handle.min + Math.round((clamped - handle.min) / handle.step) * handle.step;
  const bounded = Math.min(handle.max, Math.max(handle.min, snapped));
  // Avoid float noise like 80.00000000001 in the source file.
  return Math.round(bounded * 1000) / 1000;
}

/**
 * Value after dragging the edge handle by `axisDeltaMm` model units.
 * The model is rendered centred, so moving one edge out by d grows the
 * overall dimension by 2d.
 */
export function dimensionValueFromDrag(
  handle: DimensionHandle,
  startValue: number,
  axisDeltaMm: number,
): number {
  return clampDimensionValue(handle, startValue + 2 * axisDeltaMm);
}
