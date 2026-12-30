import type { Parameter } from "@shared/types";
import { isMeasurementParameter } from "@/utils/parameterUtils";

/**
 * Presentation layer for model parameters: turns the model's internal
 * Customizer schema into something a person can read — humanised enum
 * choices, a correct unit (mm / ° / % / × / none), and a plain-text
 * "range · original" line shown under the field instead of hiding the
 * facts in a tooltip.
 */

function nameTokens(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
}

function parameterTokens(param: Parameter): string[] {
  return [...nameTokens(param.name), ...nameTokens(param.displayName)];
}

const ANGLE_TOKENS = new Set(["angle", "rotation", "rotate", "degree", "degrees", "deg", "tilt", "twist", "pitch", "yaw", "roll", "lean", "slope"]);
const PERCENT_TOKENS = new Set(["percent", "percentage", "pct"]);
const RATIO_TOKENS = new Set(["ratio", "fraction", "proportion"]);
const FACTOR_TOKENS = new Set(["factor", "scale", "scaling", "multiplier"]);

/**
 * The unit to show next to a numeric parameter's value. Angles get °,
 * percentages %, factors ×, measurements mm; counts, seeds and ratios
 * get no suffix (a ratio's percentage equivalent is spelled out in the
 * meta line instead, since the stored value stays a ratio).
 */
export function parameterUnit(param: Parameter): string {
  if (param.type !== "number" && param.type !== undefined) return "";
  const tokens = parameterTokens(param);
  const description = (param.description ?? "").toLowerCase();
  if (tokens.some((token) => PERCENT_TOKENS.has(token)) || /%|percent/.test(description)) {
    // A description mentioning percent only counts when the name does not
    // already say it is a plain measurement.
    if (tokens.some((token) => PERCENT_TOKENS.has(token)) || !isMeasurementParameter(param)) {
      return "%";
    }
  }
  if (tokens.some((token) => ANGLE_TOKENS.has(token)) || /degree|°/.test(description)) {
    return "°";
  }
  if (tokens.some((token) => FACTOR_TOKENS.has(token))) return "×";
  if (tokens.some((token) => RATIO_TOKENS.has(token))) return "";
  return isMeasurementParameter(param) ? "mm" : "";
}

/** True when the value is a 0–1 style ratio worth also showing as %. */
export function isRatioParameter(param: Parameter): boolean {
  return parameterTokens(param).some((token) => RATIO_TOKENS.has(token));
}

/** Compact number formatting: no trailing zeros, no float noise. */
export function formatParameterNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  const rounded = Math.round(value * 1000) / 1000;
  return String(rounded);
}

/** "42 mm", "45°", "50%", "1.5×", "0.35 (= 35%)" for ratios. */
export function formatParameterValue(param: Parameter, value: number): string {
  const unit = parameterUnit(param);
  const number = formatParameterNumber(value);
  if (unit === "°" || unit === "%" || unit === "×") return `${number}${unit}`;
  if (unit) return `${number} ${unit}`;
  if (isRatioParameter(param) && value >= 0 && value <= 1) {
    return `${number} (= ${formatParameterNumber(value * 100)}%)`;
  }
  return number;
}

/**
 * Plain-text facts under a numeric field: the allowed range when the
 * source declares one, and the model's original value when known.
 * An invented slider range is never presented as an allowed range.
 */
export function parameterMetaText(
  param: Parameter,
  original: Parameter["value"] | undefined,
): string | null {
  const parts: string[] = [];
  const { min, max } = param.range ?? {};
  if (Number.isFinite(min) && Number.isFinite(max)) {
    const unit = parameterUnit(param);
    const suffix = unit === "°" || unit === "%" || unit === "×" ? unit : unit ? ` ${unit}` : "";
    parts.push(
      `Range ${formatParameterNumber(min!)}–${formatParameterNumber(max!)}${suffix}`,
    );
  }
  if (typeof original === "number" && Number.isFinite(original)) {
    parts.push(`Original ${formatParameterValue(param, original)}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * Humanise a raw enum choice: "print_layout" → "Print layout",
 * "assembled" → "Assembled", "flatPrint" → "Flat print". A label the
 * model author wrote is kept when it already reads like prose (has a
 * space or differs from the raw value in more than separators/case);
 * values that are plain numbers or short codes stay untouched.
 */
export function humanizeEnumChoice(
  value: string | number,
  label?: string,
): string {
  const raw = String(value);
  // Font file paths read as raw internals ("liberation-fonts/
  // LiberationSans-Bold.ttf"); show the friendly font name instead.
  if (/\.(ttf|otf|woff2?)$/i.test(raw.trim())) {
    const base = raw.trim().split("/").pop()!.replace(/\.(ttf|otf|woff2?)$/i, "");
    return base.replace(/([a-z])([A-Z])/g, "$1 $2").split(/[\s_-]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  }
  if (label && label !== raw) {
    // Author labels that are themselves raw identifiers get humanised too.
    if (/^[a-z0-9]+([_-][a-z0-9]+)+$/i.test(label.trim())) {
      return humanizeIdentifier(label.trim());
    }
    return label;
  }
  if (/^-?\d+(\.\d+)?$/.test(raw)) return raw;
  if (!/[_-]/.test(raw) && !/[a-z][A-Z]/.test(raw) && raw.length <= 3) {
    return raw;
  }
  return humanizeIdentifier(raw);
}

function humanizeIdentifier(identifier: string): string {
  const words = identifier
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((word) =>
      // Keep short all-caps codes (2D, STL, XY) as they are.
      /^[A-Z0-9]{2,4}$/.test(word) ? word : word.toLowerCase(),
    );
  if (words.length === 0) return identifier;
  words[0] = words[0].charAt(0).toUpperCase() + words[0].slice(1);
  return words.join(" ");
}

/**
 * Extra explanation for choices whose meaning is not obvious from the
 * label alone. Only well-known layout choices are explained; anything
 * else returns null rather than guessing at model semantics.
 */
export function enumChoiceHint(value: string | number): string | null {
  const raw = String(value).toLowerCase();
  if (raw === "print_layout" || raw === "print" || raw === "flat") {
    return "Parts laid out flat, ready to print.";
  }
  if (raw === "assembled" || raw === "assembly") {
    return "Parts shown put together, as the finished model looks.";
  }
  return null;
}
