import { Parameter } from '@shared/types';

/**
 * Calculates intuitive min and max values for a parameter based on its default value
 * Creates ranges like: 94mm -> 0-100, 2.7 -> 0-10, 0.5 -> 0-1
 * Range is fixed based on default value to prevent runaway expansion
 */
export function calculateParameterRange(param: Parameter): {
  min: number;
  max: number;
} {
  // If explicit range is provided, use it
  if (
    Number.isFinite(param.range?.min) &&
    Number.isFinite(param.range?.max) &&
    param.range!.min! < param.range!.max!
  ) {
    return { min: param.range!.min!, max: param.range!.max! };
  }

  const rawDefault = Number(param.defaultValue);
  const defaultValue = Number.isFinite(rawDefault) ? rawDefault : 0;

  // Use only the default value for range calculation to prevent runaway expansion
  const referenceValue = Math.abs(defaultValue);

  // Handle zero or very small values
  if (referenceValue <= 0.001) {
    return { min: 0, max: 1 };
  }

  // Calculate the order of magnitude
  const magnitude = Math.floor(Math.log10(referenceValue));
  const normalizedValue = referenceValue / Math.pow(10, magnitude);

  let rangeMultiplier: number;

  // Determine appropriate range based on normalized value
  // Round up to next nice number: 1, 2, 5, or 10
  if (normalizedValue <= 1) {
    rangeMultiplier = 1;
  } else if (normalizedValue <= 2) {
    rangeMultiplier = 2;
  } else if (normalizedValue <= 5) {
    rangeMultiplier = 5;
  } else {
    rangeMultiplier = 10;
  }

  let maxValue = rangeMultiplier * Math.pow(10, magnitude);
  if (!Number.isFinite(maxValue) || maxValue <= 0) return { min: 0, max: 1 };

  // Special handling for values that should round up to next nice range
  // e.g., 94 -> 100, 2.7 -> 10 (since 2.7 is closer to 10 than 5)
  if (referenceValue > maxValue * 0.5) {
    if (rangeMultiplier === 1) {
      rangeMultiplier = 2;
    } else if (rangeMultiplier === 2) {
      rangeMultiplier = 5;
    } else if (rangeMultiplier === 5) {
      rangeMultiplier = 10;
    } else {
      rangeMultiplier = 10;
    }
    maxValue = rangeMultiplier * Math.pow(10, magnitude);
  }

  // Determine minimum value
  let minValue: number;
  if (Number.isFinite(param.range?.min) && param.range!.min! < maxValue) {
    minValue = param.range!.min!;
  } else {
    // For negative default values, use symmetric range
    // For positive default values, start from 0
    if (defaultValue < 0) {
      minValue = -maxValue;
    } else {
      minValue = 0;
    }
  }

  return Number.isFinite(minValue) && Number.isFinite(maxValue) && minValue < maxValue
    ? { min: minValue, max: maxValue }
    : { min: 0, max: 1 };
}

/**
 * Calculates an appropriate step size for a parameter based on its range
 */
export function calculateParameterStep(param: Parameter): number {
  // If explicit step is provided, use it
  if (Number.isFinite(param.range?.step) && param.range!.step! > 0) {
    return param.range!.step!;
  }

  const { min, max } = calculateParameterRange(param);
  const range = max - min;

  // Handle very small ranges
  if (range <= 0.001) {
    return 0.001;
  }

  // Calculate step as 1% of the range, rounded to a nice number
  const rawStep = range / 100;
  const magnitude = Math.floor(Math.log10(rawStep));
  const normalizedStep = rawStep / Math.pow(10, magnitude);

  let stepMultiplier: number;
  if (normalizedStep <= 1) {
    stepMultiplier = 1;
  } else if (normalizedStep <= 2) {
    stepMultiplier = 2;
  } else if (normalizedStep <= 5) {
    stepMultiplier = 5;
  } else {
    stepMultiplier = 10;
  }

  return stepMultiplier * Math.pow(10, magnitude);
}

/**
 * Determines if a parameter represents a measurement in millimeters.
 *
 * Token-based on purpose: substring matching labelled dimensionless
 * factors as "mm" whenever their name also contained a measurement word
 * ("size_factor", "branch_length_ratio"). A dimensionless token
 * (factor, ratio, scale, count, angle, …) always wins; otherwise a
 * measurement token, an "_mm" suffix, or an explicit mm mention in the
 * description counts as a measurement.
 */
const DIMENSIONLESS_TOKENS = new Set([
  'factor', 'ratio', 'scale', 'scaling', 'percent', 'percentage',
  'count', 'amount', 'number', 'angle', 'rotation', 'degree', 'degrees',
  'seed', 'resolution', 'quality', 'strength', 'density', 'opacity',
  'alpha', 'iteration', 'iterations', 'segment', 'segments', 'side',
  'sides', 'teeth', 'row', 'rows', 'column', 'columns', 'layer',
  'layers', 'multiplier', 'exponent', 'fraction', 'proportion',
  'temperature', 'speed', 'duration', 'weight', 'fn', 'fa', 'fs',
]);
const MEASUREMENT_TOKENS = new Set([
  'width', 'height', 'length', 'depth', 'thickness', 'radius',
  'diameter', 'distance', 'size', 'offset', 'gap', 'spacing', 'margin',
  'padding', 'inset', 'extrude', 'dimension', 'dimensions', 'clearance',
  'chamfer', 'fillet', 'bore', 'wall',
]);

function nameTokens(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
}

export function isMeasurementParameter(param: Parameter): boolean {
  if (param.type !== 'number' && param.type !== undefined) {
    return false;
  }
  const tokens = [
    ...nameTokens(param.name),
    ...nameTokens(param.displayName),
  ];
  if (tokens.some((token) => DIMENSIONLESS_TOKENS.has(token))) return false;
  if (/(^|_)mm$/i.test(param.name)) return true;
  if (tokens.some((token) => MEASUREMENT_TOKENS.has(token))) return true;
  return /\bmm\b|millimet/i.test(param.description ?? '');
}

/**
 * Resolve any CSS color value (named or hex) to a #RRGGBB hex string, or
 * return '' when the input isn't a color. Used both to detect color-typed
 * string parameters and to normalize the value for the native/hex picker.
 *
 * Called once per ParameterInput render, so we memoize by input value and
 * reuse a module-level canvas rather than allocating one each time.
 *
 * Detection trick: canvas fillStyle silently keeps the previous value on
 * invalid input. We seed it with 'transparent' (normalizes to
 * 'rgba(0, 0, 0, 0)' — never a 6-char hex, so no collision with any real
 * color the user might declare) and check whether setting the user value
 * changed the normalized form. Opaque colors round-trip to #rrggbb;
 * rejected inputs leave the sentinel intact.
 */
const cssHexCache = new Map<string, string>();
let cssHexCtx: CanvasRenderingContext2D | null = null;
let cssHexSentinelNormalized: string | null = null;

export function cssToHex(value: string): string {
  if (typeof value !== 'string' || !value) return '';
  const cached = cssHexCache.get(value);
  if (cached !== undefined) return cached;

  if (typeof document === 'undefined') return '';
  if (!cssHexCtx) {
    cssHexCtx = document.createElement('canvas').getContext('2d');
    if (cssHexCtx) {
      cssHexCtx.fillStyle = 'transparent';
      cssHexSentinelNormalized = cssHexCtx.fillStyle;
    }
  }
  if (!cssHexCtx || cssHexSentinelNormalized === null) return '';

  cssHexCtx.fillStyle = cssHexSentinelNormalized;
  cssHexCtx.fillStyle = value;
  const normalized = cssHexCtx.fillStyle;
  let result = '';
  if (normalized !== cssHexSentinelNormalized) {
    if (/^#[0-9a-f]{6}$/i.test(normalized)) {
      result = normalized.toUpperCase();
    }
  }
  cssHexCache.set(value, result);
  return result;
}

/**
 * True when the parameter is a string whose value parses as a CSS color.
 * Used to route rendering to the ColorPicker UI and to group color params
 * together at the bottom of the parameter panel.
 */
export function isColorParameter(param: Parameter): boolean {
  if (param.type !== 'string') return false;
  return cssToHex(String(param.value ?? param.defaultValue ?? '')) !== '';
}

/**
 * Validates and sanitizes a parameter value
 */
export function validateParameterValue(
  param: Parameter,
  value: Parameter['value'],
): Parameter['value'] {
  if (param.type === 'number' || !param.type) {
    // Empty edits, NaN and Infinity must never reach a slider or SCAD output.
    const numeric = typeof value === 'string' && !value.trim()
      ? NaN : Number(value);
    const fallback = Number(param.defaultValue);
    const safeValue = Number.isFinite(numeric)
      ? numeric : Number.isFinite(fallback) ? fallback : 0;
    const { min, max } = calculateParameterRange(param);
    return Math.min(max, Math.max(min, safeValue));
  }

  return value;
}

/**
 * Like validateParameterValue, but also explains the adjustment when
 * the entered value could not be used as typed. Silently turning 999
 * into 36 looks like the input was ignored; the notice says why.
 */
export function explainParameterValue(
  param: Parameter,
  value: Parameter['value'],
): { value: Parameter['value']; notice: string | null } {
  const validated = validateParameterValue(param, value);
  if (param.type !== 'number' && param.type) {
    return { value: validated, notice: null };
  }
  const numeric = typeof value === 'string' && !value.trim()
    ? NaN : Number(value);
  if (!Number.isFinite(numeric)) {
    return {
      value: validated,
      notice: `Not a number — reset to ${validated}.`,
    };
  }
  if (numeric !== validated) {
    const { min, max } = calculateParameterRange(param);
    return {
      value: validated,
      notice: `${numeric} is outside the allowed range ${min}–${max}, so ${validated} is used.`,
    };
  }
  return { value: validated, notice: null };
}

export function updateParameter(code: string, param: Parameter): string {
  const escapedName = escapeRegExp(param.name);
  const regex = new RegExp(
    `^\\s*(${escapedName}\\s*=\\s*)[^;]+;([\\t\\f\\cK ]*\\/\\/[^\n]*)?`,
    'm',
  );
  // Default to assuming the type is number
  if (!param.type) {
    return code.replace(regex, `$1${param.value};$2`);
  }
  switch (param.type) {
    case 'string':
      return code.replace(
        regex,
        `$1"${escapeReplacement(escapeQuotes(param.value as string))}";$2`,
      );
    case 'number':
      return code.replace(regex, `$1${param.value};$2`);
    case 'boolean':
      return code.replace(regex, `$1${param.value};$2`);
    case 'string[]':
      return code.replace(
        regex,
        `$1[${(param.value as string[])
          .map((value) => escapeReplacement(escapeQuotes(value)))
          .map((value) => `"${value}"`)
          .join(',')}];$2`,
      );
    case 'number[]':
      return code.replace(
        regex,
        `$1[${(param.value as number[]).join(',')}];$2`,
      );
    case 'boolean[]':
      return code.replace(
        regex,
        `$1[${(param.value as boolean[]).join(',')}];$2`,
      );
    default:
      return code;
  }
}

export function escapeRegExp(string: string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // $& means the whole matched string
}

export function escapeReplacement(string: string) {
  return string.replace(/\$/g, '$$$$');
}

export function escapeQuotes(string: string) {
  return string.replace(/"/g, '\\"');
}
