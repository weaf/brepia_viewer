// Pre-slice every built-in model at its default parameters and each
// Customizer preset, and write src/lib/printEstimates.json.
//
// Why: "Order print" hands the model to a print service that slices it
// in the visitor's browser to price it — a painted model can take a
// minute or more there. For the parameter sets Brepia already knows
// (defaults + presets) the slice result is known in advance, so Brepia
// attaches it to the handoff as `printEstimate` and the service prices
// immediately. Changed parameters carry no estimate and are sliced by
// the service as before. See docs/print-services.md.
//
// How: the same pieces the two sites already use, headless in Node —
// the vendored OpenSCAD WASM compiles each parameter set to a coloured
// OFF mesh (exactly the preview/export geometry), and three-slicer
// (the OrcaSlicer WASM kernel the print service quotes with, a
// devDependency here) slices it with the service's profile: Snapmaker
// U1 (0.4 nozzle), "0.20 Standard" process, Snapmaker PLA filament,
// with the service's prices.json print settings written over the
// presets (infill, walls, speeds, supports, build volume). Grams come
// from the kernel's filament stats (per tool when painted, prime
// tower/purge included); print time from the kernel estimate, or —
// the painted path reports none — integrated from the G-code with the
// same calibration the service uses. Only grams and seconds are
// stored; prices stay the service's business.
//
// Usage:
//   npm run estimates:print                  # regenerate everything stale
//   npm run estimates:print -- --force       # re-slice even unchanged models
//   npm run estimates:print -- --model snow  # only models matching "snow"
//   npm run estimates:print -- --limit 5     # first N parameter sets
// Set GITHUB_TOKEN to raise the GitHub API rate limit (recommended in CI).
//   npm run estimates:print -- --concurrency 2
//
// Run it whenever the model library changes (the catalog tree SHA in
// the output says what it was generated from; a model whose folder
// changed no longer matches its stored revision at runtime, so stale
// estimates are never sent — they just stop hitting until regenerated).
// Models larger than the build volume in the sliced orientation, and
// parameter sets that fail to compile or slice, are recorded under
// "failures" with the reason instead of an estimate.
import { fork } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import parseParameters from "../shared/parseParameters.ts";
import { parameterHash, projectFilesHash } from "../shared/printEstimate.ts";
import { createHash } from "node:crypto";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT_PATH = join(root, "src/lib/printEstimates.json");

// The print service's quoting profile. Keep in step with the service:
// printer/process/filament presets plus its prices.json print settings.
const PROFILE = { printer: "Snapmaker U1 (0.4 nozzle)", material: "PLA" };
const PROCESS_PROFILE = "0.20 Standard @Snapmaker U1 (0.4 nozzle)";
const FILAMENT_PROFILE = "Snapmaker PLA @U1";
const BUILD_VOLUME_MM = { x: 270, y: 270, z: 270 };
const FILAMENT_DIAMETER_MM = 1.75;
const DENSITY_G_CM3 = 1.24;
const PROFILE_OVERRIDES = {
  layer_height: 0.2,
  wall_loops: 3,
  sparse_infill_density: 20,
  outer_wall_speed: 50,
  inner_wall_speed: 50,
  sparse_infill_speed: 50,
  internal_solid_infill_speed: 50,
  top_surface_speed: 50,
  initial_layer_speed: 20,
  travel_speed: 150,
  enable_support: true,
  support_threshold_angle: 45,
  filament_diameter: FILAMENT_DIAMETER_MM,
  outer_wall_line_width: 0.45,
  inner_wall_line_width: 0.45,
  sparse_infill_line_width: 0.45,
  internal_solid_infill_line_width: 0.45,
  support_line_width: 0.45,
  printable_area: [
    [0, 0],
    [BUILD_VOLUME_MM.x, 0],
    [BUILD_VOLUME_MM.x, BUILD_VOLUME_MM.y],
    [0, BUILD_VOLUME_MM.y],
  ],
  printable_height: BUILD_VOLUME_MM.z,
};
const BUNDLED_LIBRARIES = ["BOSL2", "BOSL", "MCAD"];
const MAX_PAINT_FILAMENTS = 16;
const UNCOLORED_HEX = "#A0A0A0";
const SLICE_TIMEOUT_MS = 300_000;
// Bump when the slicing logic changes in a way that changes numbers;
// stored estimates are only reused when this hash still matches.
const GENERATOR_VERSION = 2;
const PROFILE_HASH = createHash("sha256")
  .update(JSON.stringify({ GENERATOR_VERSION, PROFILE, PROCESS_PROFILE, FILAMENT_PROFILE, PROFILE_OVERRIDES, DENSITY_G_CM3 }))
  .digest("hex");

// ---------------------------------------------------------------------------
// Parameter values: the same capture/normalise/apply rules as the app
// (src/lib/openScadPresets.ts), so the effective values hashed here are
// the values the app captures after applying a preset there.
// ---------------------------------------------------------------------------

function literal(parameter) {
  const value = parameter.value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return String(value);
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return JSON.stringify(value);
  throw new Error("Unsupported Customizer parameter type.");
}

function captureCustomizerValues(source) {
  const result = {};
  const vectors = {};
  for (const parameter of parseParameters(source)) {
    const part = /^(.+)\[(\d+)\]$/.exec(parameter.name);
    if (part && typeof parameter.value === "number") {
      (vectors[part[1]] ??= [])[Number(part[2])] = parameter.value;
    } else {
      result[parameter.name] = literal(parameter);
    }
  }
  for (const [name, values] of Object.entries(vectors)) {
    if (!values.every((value) => Number.isFinite(value))) continue;
    result[name] = JSON.stringify(values);
  }
  return result;
}

function knownParameterTypes(source) {
  const known = new Map();
  for (const parameter of parseParameters(source)) {
    const vector = /^(.+)\[\d+\]$/.exec(parameter.name);
    if (vector) known.set(vector[1], "number[]");
    else known.set(parameter.name, parameter.type ?? "number");
  }
  return known;
}

const NUMERIC_LITERAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function isValidLiteral(text, expectedType) {
  const value = text.trim();
  if (expectedType === "number") {
    return NUMERIC_LITERAL.test(value) && Number.isFinite(Number(value));
  }
  if (expectedType === "boolean") return value === "true" || value === "false";
  if (expectedType === "string") return text.length <= 8192;
  if (expectedType.endsWith("[]")) {
    try {
      const parts = JSON.parse(value);
      if (!Array.isArray(parts) || parts.length > 256) return false;
      const type = expectedType.slice(0, -2);
      return parts.every(
        (part) =>
          typeof part === type &&
          (type !== "number" || Number.isFinite(part)) &&
          (type !== "string" || part.length <= 8192),
      );
    } catch {
      return false;
    }
  }
  return false;
}

function normalizePresetValue(value) {
  if (typeof value === "string") return value;
  if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) {
    return String(value);
  }
  if (Array.isArray(value)) return JSON.stringify(value);
  return null;
}

/**
 * Effective values for a preset: defaults overridden by the preset's
 * known, type-valid entries — exactly what applyParameterSet does in
 * the app, so the hash matches the values captured there afterwards.
 */
function effectiveValues(source, defaults, presetSet) {
  const known = knownParameterTypes(source);
  const values = { ...defaults };
  for (const [name, raw] of Object.entries(presetSet ?? {})) {
    const expected = known.get(name);
    const normalized = normalizePresetValue(raw);
    if (!expected || normalized === null || !isValidLiteral(normalized, expected)) continue;
    values[name] = normalized;
  }
  return values;
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Rewrite parameter declarations in the source, as the app does. */
function applyValuesToSource(source, values) {
  const known = knownParameterTypes(source);
  let result = source;
  for (const [name, rawValue] of Object.entries(values)) {
    const expected = known.get(name);
    if (!expected || !isValidLiteral(rawValue, expected)) continue;
    const regex = new RegExp(
      "^([ \\t]*" + escapeRegExp(name) + "[ \\t]*=[ \\t]*)([^;\\r\\n]+)(;)",
      "m",
    );
    if (!regex.test(result)) continue;
    const replacement =
      expected === "string"
        ? JSON.stringify(rawValue)
        : expected.endsWith("[]")
          ? JSON.stringify(JSON.parse(rawValue))
          : rawValue.trim();
    result = result.replace(
      regex,
      (_all, prefix, _old, semicolon) => prefix + replacement + semicolon,
    );
  }
  return result;
}

// ---------------------------------------------------------------------------
// Catalog: same tree, preset pairing and folder fingerprint as the app
// (src/lib/builtInCatalog.ts).
// ---------------------------------------------------------------------------

function chooseSiblingCustomizerJson(files, entrypoint, otherSourcePaths) {
  const folder = entrypoint.includes("/")
    ? entrypoint.slice(0, entrypoint.lastIndexOf("/") + 1)
    : "";
  const siblings = files.filter(
    (file) =>
      file.path.startsWith(folder) &&
      !file.path.slice(folder.length).includes("/") &&
      file.path.toLowerCase().endsWith(".json"),
  );
  if (!siblings.length) return null;
  const base = entrypoint.replace(/\.scad(?:\.txt)?$/i, "");
  const preferred =
    siblings.find((file) => file.path.toLowerCase() === (base + ".json").toLowerCase()) ??
    siblings.find((file) => file.path.toLowerCase() === (entrypoint + ".json").toLowerCase());
  if (preferred) return preferred;
  const sources = otherSourcePaths.filter(
    (path) =>
      path.startsWith(folder) &&
      !path.slice(folder.length).includes("/") &&
      /\.scad(?:\.txt)?$/i.test(path),
  );
  return siblings.length === 1 && sources.length <= 1 ? siblings[0] : null;
}

function folderFingerprint(blobs, repositoryPath) {
  const folder = repositoryPath.includes("/")
    ? repositoryPath.slice(0, repositoryPath.lastIndexOf("/") + 1)
    : "";
  const relevant = blobs
    .filter((blob) =>
      folder
        ? blob.path.startsWith(folder) || !blob.path.includes("/")
        : !blob.path.includes("/"),
    )
    .sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
    .map((blob) => `${blob.path}:${blob.sha}`);
  return `tree:${relevant.join("|")}`;
}

async function fetchText(url, maxAttempts = 8) {
  let lastError;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: "application/vnd.github+json",
          // Optional: raises the API rate limit in CI / repeated runs.
          ...(process.env.GITHUB_TOKEN
            ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
            : {}),
        },
      });
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status} fetching ${url}`);
        error.status = response.status;
        throw error;
      }
      return await response.text();
    } catch (error) {
      lastError = error;
      // Rate limits (403/429 from the API) need a longer pause than a
      // transient 5xx.
      const delay =
        error.status === 403 || error.status === 429
          ? 30_000 * (attempt + 1)
          : 1000 * 2 ** attempt;
      console.log(`fetch failed (${error.message}); retrying in ${delay / 1000} s…`);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

async function fetchProjectFile(source, path) {
  return fetchText(rawUrl(source, path));
}

/**
 * Catalog tree via the GitHub API. Unauthenticated quota is small and
 * shared, so a rate-limited run retries with long pauses (fetchText)
 * rather than failing; re-running later also works, since stored
 * estimates are reused per parameter set.
 */
async function fetchCatalog(source) {
  const treeUrl =
    `https://api.github.com/repos/${encodeURIComponent(source.owner)}` +
    `/${encodeURIComponent(source.repository)}/git/trees/` +
    `${encodeURIComponent(source.branch)}?recursive=1`;
  const payload = JSON.parse(await fetchText(treeUrl));
  if (payload.truncated || !Array.isArray(payload.tree)) {
    throw new Error(`Incomplete tree for ${source.id}; estimates not updated.`);
  }
  return { sha: payload.sha, blobs: payload.tree };
}

function rawUrl(source, path) {
  return (
    `https://raw.githubusercontent.com/${source.owner}/${source.repository}/` +
    `${source.branch}/` +
    path.split("/").map(encodeURIComponent).join("/")
  );
}

/** Relative include/use/import targets of a source file. */
function sourceReferences(source) {
  const references = [];
  for (const match of source.matchAll(/^\s*(?:include|use)\s*<([^>]+)>/gm)) {
    references.push(match[1]);
  }
  for (const match of source.matchAll(/\bimport\s*\(\s*"([^"]+)"/g)) {
    references.push(match[1]);
  }
  return references;
}

function resolveReference(fromPath, target) {
  const parts = fromPath.split("/").slice(0, -1);
  for (const segment of target.replace(/\\/g, "/").split("/")) {
    if (segment === "." || segment === "") continue;
    if (segment === "..") parts.pop();
    else parts.push(segment);
  }
  return parts.join("/");
}

/**
 * Download a model's project files: the entry file plus its relative
 * include/use dependencies (bundled libraries are written from the
 * repo's own zips at compile time, as in the app).
 */
async function downloadProject(source, entryPath) {
  const files = new Map();
  let pending = [entryPath];
  while (pending.length > 0) {
    const batch = [...new Set(pending)].filter((path) => !files.has(path));
    pending = [];
    if (batch.length === 0) break;
    const fetched = await Promise.all(
      batch.map(async (path) => ({ path, content: await fetchProjectFile(source, path) })),
    );
    for (const { path, content } of fetched) {
      files.set(path, content);
      for (const target of sourceReferences(content)) {
        const rootSegment = target.replace(/\\/g, "/").split("/")[0];
        if (BUNDLED_LIBRARIES.includes(rootSegment)) continue;
        const dependency = resolveReference(path, target);
        if (!files.has(dependency) && !pending.includes(dependency)) {
          pending.push(dependency);
        }
      }
    }
  }
  return files;
}

// ---------------------------------------------------------------------------
// Compile + slice one parameter set (runs in worker child processes).
// ---------------------------------------------------------------------------

let bundledLibraryFiles = null;
async function loadBundledLibraries() {
  if (bundledLibraryFiles) return bundledLibraryFiles;
  const { unzipSync } = await import("fflate");
  bundledLibraryFiles = [];
  for (const name of BUNDLED_LIBRARIES) {
    const zip = readFileSync(join(root, "public/libraries", `${name}.zip`));
    const entries = unzipSync(new Uint8Array(zip));
    for (const [path, content] of Object.entries(entries)) {
      if (path.endsWith("/")) continue;
      bundledLibraryFiles.push({ path: `/libraries/${name}/${path}`, content });
    }
  }
  return bundledLibraryFiles;
}

async function compileToOff(files, entryPath, values) {
  const { default: openscad } = await import(
    join(root, "src/vendor/openscad-wasm/openscad.js")
  );
  const wasmBinary = readFileSync(join(root, "src/vendor/openscad-wasm/openscad.wasm"));
  const logs = [];
  const instance = await openscad({
    noInitialRun: true,
    wasmBinary,
    print: () => {},
    printErr: (line) => logs.push(line),
  });
  const mkdirp = (path) => {
    let current = "";
    for (const part of path.split("/").filter(Boolean)) {
      current += "/" + part;
      try {
        instance.FS.mkdir(current);
      } catch {
        // Already exists.
      }
    }
  };
  mkdirp("/fonts");
  instance.FS.writeFile(
    "/fonts/fonts.conf",
    '<?xml version="1.0" encoding="UTF-8"?><fontconfig></fontconfig>',
  );
  instance.FS.writeFile(
    "/fonts/Geist-Regular.ttf",
    new Int8Array(readFileSync(join(root, "public/Geist-Regular.ttf"))),
  );
  for (const file of await loadBundledLibraries()) {
    mkdirp(file.path.split("/").slice(0, -1).join("/"));
    instance.FS.writeFile(file.path, file.content);
  }
  for (const [path, content] of Object.entries(files)) {
    mkdirp("/" + path.split("/").slice(0, -1).join("/"));
    instance.FS.writeFile(
      "/" + path,
      path === entryPath ? applyValuesToSource(content, values) : content,
    );
  }
  const exitCode = instance.callMain([
    "/" + entryPath,
    "-o",
    "/out.off",
    "--backend=manifold",
    "--enable=lazy-union",
    "--enable=roof",
  ]);
  if (exitCode !== 0) {
    const detail = logs.filter((line) => /error/i.test(line)).slice(-2).join(" ");
    throw new Error(`OpenSCAD exited ${exitCode}${detail ? `: ${detail}` : ""}`);
  }
  return instance.FS.readFile("/out.off", { encoding: "utf8" });
}

/** Parse a coloured OFF mesh into triangles, palette slots and bounds. */
function parseOff(off) {
  const lines = off.split("\n");
  let index = 0;
  while (index < lines.length && (lines[index].trim() === "" || lines[index].startsWith("#"))) {
    index++;
  }
  const header = lines[index++].trim().replace(/^OFF\s*/, "");
  let counts = header.split(/\s+/).filter(Boolean).map(Number);
  if (counts.length < 2) counts = lines[index++].trim().split(/\s+/).map(Number);
  const [vertexCount, faceCount] = counts;
  const vertices = [];
  for (let i = 0; i < vertexCount; i++) {
    vertices.push(lines[index++].trim().split(/\s+/).map(Number));
  }
  const triangles = [];
  const faceHexes = [];
  const areaByHex = new Map();
  for (let i = 0; i < faceCount; i++) {
    const parts = lines[index++].trim().split(/\s+/);
    const count = Number(parts[0]);
    const indices = parts.slice(1, 1 + count).map(Number);
    const rest = parts.slice(1 + count).map(Number);
    let hex = null;
    if (rest.length >= 3 && rest.slice(0, 3).every(Number.isFinite)) {
      // OFF face colours are bytes 0-255. The manifold backend paints
      // otherwise uncoloured surfaces with scheme defaults #F9D72C /
      // #9DCB51; like the Orca export, those are not print filaments.
      const rgb = rest
        .slice(0, 3)
        .map((value) => Math.max(0, Math.min(255, Math.round(value))));
      const candidate = "#" + rgb.map((value) => value.toString(16).padStart(2, "0")).join("").toUpperCase();
      if (candidate !== "#F9D72C" && candidate !== "#9DCB51") hex = candidate;
    }
    for (let j = 1; j + 1 < indices.length; j++) {
      const triangle = [indices[0], indices[j], indices[j + 1]];
      triangles.push(triangle);
      faceHexes.push(hex);
      {
        const [a, b, c] = triangle.map((vertexIndex) => vertices[vertexIndex]);
        const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const cross = [
          ab[1] * ac[2] - ab[2] * ac[1],
          ab[2] * ac[0] - ab[0] * ac[2],
          ab[0] * ac[1] - ab[1] * ac[0],
        ];
        areaByHex.set(hex, (areaByHex.get(hex) ?? 0) + Math.hypot(...cross) / 2);
      }
    }
  }
  // Palette order mirrors the Orca export: the uncoloured placeholder
  // first when any face is uncoloured, then explicit colours in
  // encounter order. Slot 0 is the default filament either way.
  const palette = [];
  const slotForHex = new Map();
  if (faceHexes.some((hex) => hex === null)) {
    slotForHex.set(null, 0);
    palette.push(UNCOLORED_HEX);
  }
  for (const hex of faceHexes) {
    if (hex && !slotForHex.has(hex)) {
      slotForHex.set(hex, palette.length);
      palette.push(hex);
    }
  }
  if (palette.length === 0) palette.push(UNCOLORED_HEX);
  const slots = faceHexes.map((hex) => slotForHex.get(hex) ?? 0);
  const areaBySlot = palette.map((hex) =>
    hex === UNCOLORED_HEX && slotForHex.get(null) === 0
      ? (areaByHex.get(null) ?? 0)
      : (areaByHex.get(hex) ?? 0),
  );
  const mins = [Infinity, Infinity, Infinity];
  const maxs = [-Infinity, -Infinity, -Infinity];
  for (const vertex of vertices) {
    for (let axis = 0; axis < 3; axis++) {
      mins[axis] = Math.min(mins[axis], vertex[axis]);
      maxs[axis] = Math.max(maxs[axis], vertex[axis]);
    }
  }
  return {
    vertices,
    triangles,
    slots,
    palette,
    areaBySlot,
    dimensionsMm: {
      x: maxs[0] - mins[0],
      y: maxs[1] - mins[1],
      z: maxs[2] - mins[2],
    },
  };
}

function toBinaryStl(mesh) {
  const stl = new ArrayBuffer(84 + mesh.triangles.length * 50);
  const view = new DataView(stl);
  view.setUint32(80, mesh.triangles.length, true);
  mesh.triangles.forEach((triangle, triangleIndex) => {
    triangle.forEach((vertexIndex, corner) => {
      const vertex = mesh.vertices[vertexIndex];
      const offset = 84 + triangleIndex * 50 + 12 + corner * 12;
      view.setFloat32(offset, vertex[0], true);
      view.setFloat32(offset + 4, vertex[1], true);
      view.setFloat32(offset + 8, vertex[2], true);
    });
  });
  return stl;
}

/**
 * Seconds of motion in G-code (distance over feedrate, dwells added) —
 * the same integration, with the same 1.05 calibration, the print
 * service uses when the painted kernel path reports no time estimate.
 */
function gcodeSeconds(gcode) {
  let x = 0, y = 0, z = 0, e = 0;
  let feedMmMin = 1500;
  let absoluteE = true;
  let seconds = 0;
  for (const rawLine of gcode.split("\n")) {
    const line = rawLine.split(";", 1)[0].trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    const cmd = parts[0].toUpperCase();
    const arg = (letter) => {
      for (const part of parts.slice(1)) {
        if (part[0]?.toUpperCase() === letter) {
          const value = parseFloat(part.slice(1));
          return Number.isFinite(value) ? value : null;
        }
      }
      return null;
    };
    if (cmd === "M82") absoluteE = true;
    else if (cmd === "M83") absoluteE = false;
    else if (cmd === "G92") {
      const nextE = arg("E");
      if (nextE !== null) e = nextE;
    } else if (cmd === "G4") {
      seconds += (arg("S") ?? 0) + (arg("P") ?? 0) / 1000;
    } else if (cmd === "G0" || cmd === "G1" || cmd === "G2" || cmd === "G3") {
      const feed = arg("F");
      if (feed && feed > 0) feedMmMin = feed;
      const nextX = arg("X") ?? x;
      const nextY = arg("Y") ?? y;
      const nextZ = arg("Z") ?? z;
      const nextE = arg("E");
      const deltaE = nextE === null ? 0 : absoluteE ? nextE - e : nextE;
      if (nextE !== null) e = absoluteE ? nextE : e + nextE;
      const distance = Math.max(
        Math.hypot(nextX - x, nextY - y, nextZ - z),
        Math.abs(deltaE),
      );
      if (distance > 0) seconds += distance / (feedMmMin / 60);
      x = nextX; y = nextY; z = nextZ;
    }
  }
  return seconds;
}

let slicerPromise = null;
async function getSlicer() {
  if (!slicerPromise) {
    slicerPromise = (async () => {
      const { createSlicer } = await import("three-slicer");
      const settingsApi = await import("three-slicer/settings");
      const [processes, filaments] = await Promise.all([
        settingsApi.processPresets(),
        settingsApi.filamentPresets(),
      ]);
      let settings = settingsApi.applyPreset(
        {},
        settingsApi.printerSettings(PROFILE.printer),
        settingsApi.printerKeys,
      );
      settings = settingsApi.applyPreset(
        settings,
        processes.settingsFor(PROCESS_PROFILE),
        processes.keys,
      );
      settings = settingsApi.applyPreset(
        settings,
        filaments.settingsFor(FILAMENT_PROFILE),
        filaments.keys,
      );
      const params = settingsApi.deriveKernelParams({ ...settings, ...PROFILE_OVERRIDES });
      return { slicer: await createSlicer(), params };
    })();
  }
  return slicerPromise;
}

const round = (value, decimals) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

async function sliceMesh(mesh) {
  const { slicer, params } = await getSlicer();
  const stl = toBinaryStl(mesh);
  const gramsPerMm =
    (Math.PI * (FILAMENT_DIAMETER_MM / 2) ** 2 * DENSITY_G_CM3) / 1000;
  const paintable =
    mesh.palette.length >= 2 && mesh.palette.length <= MAX_PAINT_FILAMENTS;
  const jobParams = { ...params };
  let painted = false;
  if (paintable) {
    slicer.paintPrepare(new Uint8Array(stl.slice(0)));
    const paintCode = (slot) =>
      slot === 0 ? "4" : slot === 1 ? "8" : `${(slot - 2).toString(16).toUpperCase()}C`;
    const facets = new Int32Array(mesh.triangles.length);
    const codes = new Array(mesh.triangles.length);
    for (let i = 0; i < mesh.triangles.length; i++) {
      facets[i] = i;
      // Uncoloured facets print on the first filament, as in the service.
      codes[i] = paintCode(Math.max(0, mesh.slots[i]));
    }
    const applied = slicer.module.selector_import_paint(facets, codes.join("\n"));
    painted = applied > 0;
    if (painted) jobParams.extruder_count = mesh.palette.length;
  } else {
    slicer.paintClear();
  }
  const streamedGcode = [];
  const result = slicer.slice(new Uint8Array(stl), jobParams, {
    onLayer: (layer) => {
      if (painted && layer.gcode) streamedGcode.push(layer.gcode);
    },
  });
  if (result.error) throw new Error(`Slicer error: ${result.error}`);
  const filamentMm = Number(result.stats?.filament_mm);
  if (!Number.isFinite(filamentMm) || filamentMm <= 0) {
    throw new Error("Slicer returned no filament for this model.");
  }
  const kernelSeconds = Number(result.stats?.time_estimate);
  const gcode = result.gcode ?? (streamedGcode.length ? streamedGcode.join("") : null);
  const seconds =
    Number.isFinite(kernelSeconds) && kernelSeconds > 0
      ? kernelSeconds
      : gcode
        ? gcodeSeconds(gcode) * 1.05
        : null;
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) {
    throw new Error("Slicer returned no print time for this model.");
  }
  const totalGrams = filamentMm * gramsPerMm;
  const purgeMm = Number(result.stats?.filament_mm_purge);
  const primeTowerGrams =
    Number.isFinite(purgeMm) && purgeMm > 0 ? round(purgeMm * gramsPerMm, 3) : 0;

  let filaments;
  const byTool =
    painted && Array.isArray(result.stats?.filament_mm_by_tool)
      ? result.stats.filament_mm_by_tool
      : null;
  if (byTool && byTool.some((mm) => Number(mm) > 0)) {
    filaments = mesh.palette
      .map((colorHex, slot) => ({
        colorHex,
        grams: round((Number(byTool[slot]) || 0) * gramsPerMm, 3),
      }))
      .filter((filament) => filament.grams > 0);
  } else if (mesh.palette.length > 1) {
    // Too many colours to paint (or painting failed): split the sliced
    // total by coloured surface area, the service's own fallback.
    const totalArea = mesh.areaBySlot.reduce((sum, area) => sum + area, 0);
    filaments =
      totalArea > 0
        ? mesh.palette
            .map((colorHex, slot) => ({
              colorHex,
              grams: round((totalGrams * mesh.areaBySlot[slot]) / totalArea, 3),
            }))
            .filter((filament) => filament.grams > 0)
        : [{ colorHex: mesh.palette[0], grams: round(totalGrams, 3) }];
  } else {
    filaments = [
      { colorHex: mesh.palette[0] ?? UNCOLORED_HEX, grams: round(totalGrams, 3) },
    ];
  }
  return {
    dimensionsMm: {
      x: round(mesh.dimensionsMm.x, 2),
      y: round(mesh.dimensionsMm.y, 2),
      z: round(mesh.dimensionsMm.z, 2),
    },
    printTimeSeconds: Math.round(seconds),
    filaments,
    ...(primeTowerGrams > 0 ? { primeTowerGrams } : {}),
  };
}

async function runJob(job) {
  const off = await compileToOff(job.files, job.entryPath, job.values);
  const mesh = parseOff(off);
  if (mesh.triangles.length === 0) throw new Error("Model compiled to no geometry.");
  const { x, y, z } = mesh.dimensionsMm;
  if (x > BUILD_VOLUME_MM.x || y > BUILD_VOLUME_MM.y || z > BUILD_VOLUME_MM.z) {
    // The service does not slice an oversize plate either; it quotes a
    // labelled geometry estimate. No pre-sliced estimate is stored.
    const error = new Error(
      `oversize: ${round(x, 1)}×${round(y, 1)}×${round(z, 1)} mm exceeds the ` +
        `${BUILD_VOLUME_MM.x}×${BUILD_VOLUME_MM.y}×${BUILD_VOLUME_MM.z} mm build volume`,
    );
    error.oversize = true;
    throw error;
  }
  return sliceMesh(mesh);
}

// Worker mode: slice jobs sent over IPC, one at a time. Slicing blocks
// the thread in WASM, so parallelism is child processes.
if (process.argv.includes("--worker")) {
  process.on("message", async (job) => {
    try {
      const estimate = await runJob(job);
      process.send({ id: job.id, ok: true, estimate });
    } catch (error) {
      process.send({
        id: job.id,
        ok: false,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  });
} else {
  await main();
}

async function main() {
  const args = process.argv.slice(2);
  const option = (name) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const force = args.includes("--force");
  const modelFilter = option("--model")?.toLowerCase();
  const limit = option("--limit") ? Number(option("--limit")) : Infinity;
  const concurrency = Math.max(1, Number(option("--concurrency") ?? 4) || 4);

  const repositories = JSON.parse(
    readFileSync(join(root, "src/lib/modelRepositories.json"), "utf8"),
  );
  let existing = null;
  if (!force && existsSync(OUTPUT_PATH)) {
    try {
      existing = JSON.parse(readFileSync(OUTPUT_PATH, "utf8"));
    } catch {
      console.log("Existing estimates file is unreadable; regenerating from scratch.");
    }
  }
  // Stored estimates are only reused under the exact profile/settings
  // they were sliced with.
  const reusable =
    existing && existing.profileHash === PROFILE_HASH ? existing : null;

  // Subset runs (--model/--limit) merge into the existing file instead
  // of replacing it; a full run prunes models gone from the catalog.
  const subsetRun = Boolean(modelFilter) || Number.isFinite(limit);
  const models = subsetRun && existing ? { ...existing.models } : {};
  const catalogModelIds = new Set();
  const failures = [];
  const jobs = [];
  let catalogTreeSha = "";
  let reused = 0;

  for (const source of repositories) {
    const catalog = await fetchCatalog(source);
    catalogTreeSha = catalog.sha;
    const blobs = catalog.blobs
      .filter(
        (entry) =>
          entry.type === "blob" &&
          typeof entry.path === "string" &&
          typeof entry.sha === "string",
      )
      .map((entry) => ({ path: entry.path.replace(/\\/g, "/"), sha: entry.sha, size: entry.size }));
    const prefix = source.path ? `${source.path}/` : "";
    const jsonFiles = blobs.filter((blob) => blob.path.toLowerCase().endsWith(".json"));
    const scadPaths = blobs
      .filter((blob) => /\.scad$/i.test(blob.path))
      .map((blob) => blob.path);

    // A subset run merges into the existing file, but carried-over
    // models must still match the current catalog: a model whose
    // folder changed since it was sliced would never match in the
    // app (sourceRevision differs), so shipping it only looks like
    // coverage that does not exist. Drop stale entries loudly; a
    // full run re-slices them.
    if (subsetRun) {
      for (const [modelId, model] of Object.entries(models)) {
        if (!modelId.startsWith(`${source.id}:`)) continue;
        const path = modelId.slice(source.id.length + 1);
        const repositoryPath = prefix ? `${prefix}${path}` : path;
        const current = scadPaths.includes(repositoryPath)
          ? folderFingerprint(blobs, repositoryPath)
          : null;
        if (current !== model.sourceRevision) {
          console.log(
            `${modelId}: dropping stale estimates (model changed since slicing; run a full estimates:print to refresh)`,
          );
          delete models[modelId];
        }
      }
    }

    for (const blob of blobs) {
      if (!/\.scad$/i.test(blob.path)) continue;
      if (prefix && !blob.path.startsWith(prefix)) continue;
      const path = prefix ? blob.path.slice(prefix.length) : blob.path;
      const modelId = `${source.id}:${path}`;
      if (modelFilter && !modelId.toLowerCase().includes(modelFilter)) continue;
      catalogModelIds.add(modelId);
      const sourceRevision = folderFingerprint(blobs, blob.path);
      try {
        const files = await downloadProject(source, blob.path);
        const entrySource = files.get(blob.path);
        const defaults = captureCustomizerValues(entrySource);
        const types = Object.fromEntries(knownParameterTypes(entrySource));
        const projectHash = await projectFilesHash(
          [...files].map(([path, content]) => ({ path, content })),
        );
        const preset = chooseSiblingCustomizerJson(jsonFiles, blob.path, scadPaths);
        let presetSets = {};
        if (preset) {
          try {
            const parsed = JSON.parse(await fetchProjectFile(source, preset.path));
            if (parsed && typeof parsed === "object" && parsed.parameterSets) {
              presetSets = parsed.parameterSets;
            }
          } catch (error) {
            failures.push({
              modelId,
              reason: `preset file unreadable: ${error instanceof Error ? error.message : error}`,
            });
          }
        }
        const parameterSets = [
          { presetName: undefined, values: defaults },
          ...Object.entries(presetSets).map(([presetName, set]) => ({
            presetName,
            values: effectiveValues(entrySource, defaults, set),
          })),
        ];
        // Reuse stored estimates per parameter set when the model and
        // profile are unchanged; failed or missing sets are (re)sliced.
        const previous = reusable?.models?.[modelId];
        const previousByHash =
          previous &&
          previous.sourceRevision === sourceRevision &&
          previous.projectHash === projectHash
            ? new Map(previous.estimates.map((estimate) => [estimate.parameterHash, estimate]))
            : new Map();
        const kept = [];
        const seenHashes = new Set();
        for (const parameterSet of parameterSets) {
          const hash = await parameterHash(parameterSet.values, types);
          if (seenHashes.has(hash)) continue; // duplicate preset/default
          seenHashes.add(hash);
          const stored = previousByHash.get(hash);
          if (stored) {
            kept.push(stored);
            reused++;
            continue;
          }
          jobs.push({
            id: jobs.length,
            modelId,
            presetName: parameterSet.presetName,
            parameterHash: hash,
            values: parameterSet.values,
            files: Object.fromEntries(files),
            entryPath: blob.path,
            sourceSha: blob.sha,
            sourceRevision,
            projectHash,
          });
        }
        if (kept.length > 0) {
          models[modelId] = {
            sourceSha: blob.sha,
            sourceRevision,
            projectHash,
            complete: jobs.every((job) => job.modelId !== modelId),
            estimates: kept,
          };
        } else if (!subsetRun) {
          delete models[modelId];
        }
        console.log(
          `${modelId}: ${parameterSets.length} parameter sets (${seenHashes.size} unique, ${kept.length} reused)`,
        );
      } catch (error) {
        failures.push({
          modelId,
          reason: error instanceof Error ? error.message : String(error),
        });
        console.log(`${modelId}: FAILED to prepare — ${failures.at(-1).reason}`);
      }
    }
  }

  const selectedJobs = jobs.slice(0, limit);
  console.log(
    `Slicing ${selectedJobs.length} parameter sets with ${concurrency} workers` +
      (reused ? ` (${reused} estimates reused)` : "") +
      "…",
  );

  const results = new Map();
  let nextJob = 0;
  let completed = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, selectedJobs.length) }, async () => {
      let worker = fork(fileURLToPath(import.meta.url), ["--worker"], {
        stdio: ["ignore", "inherit", "inherit", "ipc"],
      });
      const runOne = (job) =>
        new Promise((resolve) => {
          let settled = false;
          const finish = (result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            worker.off("message", onMessage);
            worker.off("exit", onExit);
            resolve(result);
          };
          const timer = setTimeout(() => {
            worker.kill("SIGKILL");
            finish({ ok: false, reason: `timed out after ${SLICE_TIMEOUT_MS / 1000} s` });
          }, SLICE_TIMEOUT_MS);
          const onMessage = (message) => {
            if (message.id === job.id) finish(message);
          };
          const onExit = (code, signal) => {
            finish({
              ok: false,
              reason: `slicer worker exited (${signal ?? code})`,
            });
          };
          worker.on("message", onMessage);
          worker.once("exit", onExit);
          try {
            worker.send(job);
          } catch {
            finish({ ok: false, reason: "slicer worker channel closed" });
          }
        });
      let jobsOnWorker = 0;
      while (nextJob < selectedJobs.length) {
        const job = selectedJobs[nextJob++];
        const started = Date.now();
        const result = await runOne(job);
        jobsOnWorker++;
        if (worker.killed || worker.exitCode !== null || jobsOnWorker >= 12) {
          worker.kill();
          jobsOnWorker = 0;
          worker = fork(fileURLToPath(import.meta.url), ["--worker"], {
            stdio: ["ignore", "inherit", "inherit", "ipc"],
          });
        }
        results.set(job.id, result);
        completed++;
        const label = job.presetName ? `${job.modelId} [${job.presetName}]` : job.modelId;
        console.log(
          `[${completed}/${selectedJobs.length}] ${label}: ` +
            (result.ok
              ? `${result.estimate.filaments.reduce((sum, f) => sum + f.grams, 0).toFixed(1)} g, ` +
                `${Math.round(result.estimate.printTimeSeconds / 60)} min`
              : `FAILED — ${result.reason}`) +
            ` (${((Date.now() - started) / 1000).toFixed(1)} s)`,
        );
        writeOutput();
      }
      worker.kill();
    }),
  );

  function writeOutput() {
    // Deep-copy estimate lists: results are merged in below, and this
    // runs after every job — mutating the shared arrays would
    // duplicate estimates on each write.
    const outputModels = Object.fromEntries(
      Object.entries(models).map(([modelId, model]) => [
        modelId,
        { ...model, estimates: [...model.estimates] },
      ]),
    );
    const outputFailures = [...failures];
    for (const job of selectedJobs) {
      const result = results.get(job.id);
      if (!result) continue;
      if (result.ok) {
        const model = (outputModels[job.modelId] ??= {
          sourceSha: job.sourceSha,
          sourceRevision: job.sourceRevision,
          projectHash: job.projectHash,
          estimates: [],
        });
        model.estimates.push({
          ...(job.presetName ? { presetName: job.presetName } : {}),
          parameterHash: job.parameterHash,
          ...result.estimate,
        });
      } else {
        outputFailures.push({
          modelId: job.modelId,
          ...(job.presetName ? { presetName: job.presetName } : {}),
          reason: result.reason,
        });
      }
    }
    for (const [modelId, model] of Object.entries(outputModels)) {
      model.estimates.sort((a, b) =>
        (a.presetName ?? "").localeCompare(b.presetName ?? ""),
      );
      // A model is only reusable on the next run once every one of its
      // parameter sets has resolved; an interrupted run must not leave
      // a partial model that later looks complete.
      const modelJobs = selectedJobs.filter((job) => job.modelId === modelId);
      if (modelJobs.length > 0) {
        model.complete =
          modelJobs.every((job) => results.has(job.id)) &&
          !jobs.some((job) => job.modelId === modelId && !selectedJobs.includes(job));
      }
    }
    if (!subsetRun) {
      for (const modelId of Object.keys(outputModels)) {
        if (!catalogModelIds.has(modelId)) delete outputModels[modelId];
      }
    }
    const output = {
      version: 1,
      generatedAt: new Date().toISOString(),
      catalogTreeSha,
      profile: PROFILE,
      profileHash: PROFILE_HASH,
      models: Object.fromEntries(
        Object.entries(outputModels).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      ),
      failures: outputFailures,
    };
    writeFileSync(`${OUTPUT_PATH}.tmp`, `${JSON.stringify(output, null, 1)}\n`);
    renameSync(`${OUTPUT_PATH}.tmp`, OUTPUT_PATH);
    return output;
  }

  const output = writeOutput();
  const estimateCount = Object.values(output.models).reduce(
    (sum, model) => sum + model.estimates.length,
    0,
  );
  console.log(
    `Wrote ${OUTPUT_PATH}: ${estimateCount} estimates for ` +
      `${Object.keys(output.models).length} models, ${output.failures.length} failures ` +
      `(catalog tree ${catalogTreeSha.slice(0, 12)}).`,
  );
}
