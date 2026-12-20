/**
 * Parse the OpenSCAD worker log into console entries for the preview UI.
 *
 * The WASM renderer already captures everything OpenSCAD prints: the worker
 * wires Emscripten `print`/`printErr` into `log.stdOut`/`log.stdErr` and
 * returns them with every preview response (failures carry the same lines on
 * `OpenSCADError.stdErr`). Until now the UI discarded that log on success, so
 * `echo()` output and warnings from a successful render were invisible.
 *
 * Verified against the vendored WASM build: `echo()`, warnings, errors and
 * the render statistics all arrive on stderr, one entry per line, e.g.
 * `ECHO: "hello", 3`, `WARNING: Ignoring unknown module ...`,
 * `ERROR: Assertion 'false' failed: ...` followed by `TRACE: ...` lines.
 * Statistics (`Geometries in cache: ...`, `Total rendering time: ...`,
 * `Top level object is a 3D object ...`) and the localization notice are
 * renderer noise, not model output, so they are filtered out. Any other
 * non-empty line (e.g. `Can't parse file ...!`) is kept as info so real
 * diagnostics are never silently dropped.
 */

export type OpenScadConsoleLevel = 'echo' | 'warning' | 'error' | 'info';

export type OpenScadConsoleEntry = {
  level: OpenScadConsoleLevel;
  /** Original prefix (`ECHO`, `WARNING`, `TRACE`, ...), or null if none. */
  prefix: string | null;
  /** Message text with the prefix removed. */
  text: string;
};

export type OpenScadConsoleLog = {
  entries: OpenScadConsoleEntry[];
  /** Entries dropped because the display cap was reached. */
  truncatedCount: number;
};

/**
 * Display cap: a model echoing inside a large loop can produce unbounded
 * output, and the panel must stay usable (and cheap to render) regardless.
 * The first entries are kept because that is where the first problem usually
 * is; the panel reports how many more were omitted.
 */
export const OPENSCAD_CONSOLE_MAX_ENTRIES = 200;

const LEVEL_PREFIXES: {
  pattern: RegExp;
  prefix: string;
  level: OpenScadConsoleLevel;
}[] = [
  { pattern: /^ECHO:\s?/, prefix: 'ECHO', level: 'echo' },
  { pattern: /^WARNING:\s?/, prefix: 'WARNING', level: 'warning' },
  { pattern: /^DEPRECATED:\s?/, prefix: 'DEPRECATED', level: 'warning' },
  { pattern: /^ERROR:\s?/, prefix: 'ERROR', level: 'error' },
  // Assertion backtraces belong with the error they follow.
  { pattern: /^TRACE:\s?/, prefix: 'TRACE', level: 'error' },
];

/** Renderer bookkeeping lines that are not model output. */
const NOISE_PATTERNS: RegExp[] = [
  /^Could not initialize localization\b/,
  /^Geometries in cache:/,
  /^Geometry cache size in bytes:/,
  /^CGAL Polyhedrons in cache:/,
  /^CGAL cache size in bytes:/,
  /^Total rendering time:/,
  /^Top level object is a (?:2D|3D) object\b/,
  /^Current top level object is (?:empty|not a 3D object)\.?$/,
  /^\s+(?:Convex|Facets|Vertices|Halfedges|Edges|Volumes):/,
];

function parseLine(rawLine: string): OpenScadConsoleEntry | null {
  const line = rawLine.replace(/\r$/, '');
  if (!line.trim()) return null;
  if (NOISE_PATTERNS.some((pattern) => pattern.test(line))) return null;
  for (const { pattern, prefix, level } of LEVEL_PREFIXES) {
    if (pattern.test(line)) {
      return { level, prefix, text: line.replace(pattern, '') };
    }
  }
  return { level: 'info', prefix: null, text: line.trim() };
}

/**
 * Build console entries from a worker log. Accepts the success shape
 * (`{ stdOut, stdErr }`) and the failure shape (stderr lines only, as carried
 * by `OpenSCADError`). stderr is parsed before stdout because that is where
 * OpenSCAD writes echo/warning/error output; stdout lines are kept as info
 * unless they carry a known prefix.
 */
export function parseOpenScadConsoleLog(
  log: { stdOut?: string[]; stdErr?: string[] } | string[] | null | undefined,
): OpenScadConsoleLog {
  const lines = Array.isArray(log)
    ? log
    : [...(log?.stdErr ?? []), ...(log?.stdOut ?? [])];
  const entries: OpenScadConsoleEntry[] = [];
  let truncatedCount = 0;
  for (const line of lines) {
    const entry = parseLine(line);
    if (!entry) continue;
    if (entries.length >= OPENSCAD_CONSOLE_MAX_ENTRIES) {
      truncatedCount += 1;
    } else {
      entries.push(entry);
    }
  }
  return { entries, truncatedCount };
}

export const EMPTY_OPENSCAD_CONSOLE_LOG: OpenScadConsoleLog = {
  entries: [],
  truncatedCount: 0,
};
