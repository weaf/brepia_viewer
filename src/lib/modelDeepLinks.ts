/**
 * Query strings are deliberately explicit: links do not execute code.
 * Optional parameter values are validated here and applied only to the
 * recipient's local copy of the model, never to the source repository.
 */
export type LinkParameterValue =
  | string
  | number
  | boolean
  | string[]
  | number[]
  | boolean[];

export type ViewerModelLink =
  | { kind: "url"; url: string; parameters?: Record<string, LinkParameterValue> }
  | {
      kind: "library";
      repositoryId: string;
      path: string;
      parameters?: Record<string, LinkParameterValue>;
    };

const MAX_ENCODED_PARAMETERS_LENGTH = 4096;
const MAX_PARAMETERS = 64;
const PARAMETER_NAME = /^[A-Za-z_$][A-Za-z0-9_$]*(\[\d+\])?$/;

function isValidScalar(value: unknown): value is string | number | boolean {
  return (
    (typeof value === "string" && value.length <= 500) ||
    (typeof value === "number" && Number.isFinite(value)) ||
    typeof value === "boolean"
  );
}

function validateParameters(value: unknown): Record<string, LinkParameterValue> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The linked model parameters are invalid.");
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length || entries.length > MAX_PARAMETERS) {
    throw new Error("The linked model parameters are invalid.");
  }
  const parameters: Record<string, LinkParameterValue> = {};
  for (const [name, parameterValue] of entries) {
    if (!PARAMETER_NAME.test(name)) {
      throw new Error("The linked model parameters are invalid.");
    }
    if (Array.isArray(parameterValue)) {
      if (
        parameterValue.length > 32 ||
        !parameterValue.every(isValidScalar) ||
        new Set(parameterValue.map((item) => typeof item)).size > 1
      ) {
        throw new Error("The linked model parameters are invalid.");
      }
      parameters[name] = parameterValue as LinkParameterValue;
    } else if (isValidScalar(parameterValue)) {
      parameters[name] = parameterValue;
    } else {
      throw new Error("The linked model parameters are invalid.");
    }
  }
  return parameters;
}

function encodeParameters(parameters: Record<string, LinkParameterValue>): string {
  const json = JSON.stringify(validateParameters(parameters));
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decodeParameters(encoded: string): Record<string, LinkParameterValue> {
  if (!encoded || encoded.length > MAX_ENCODED_PARAMETERS_LENGTH ||
      !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw new Error("The linked model parameters are invalid.");
  }
  try {
    const base64 = encoded.replaceAll("-", "+").replaceAll("_", "/");
    const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return validateParameters(JSON.parse(new TextDecoder().decode(bytes)));
  } catch (error) {
    if (error instanceof Error && error.message.includes("parameters are invalid")) throw error;
    throw new Error("The linked model parameters are invalid.", { cause: error });
  }
}

export function parseViewerModelLink(query: string): ViewerModelLink | null {
  const params = new URLSearchParams(query);
  const urls = params.getAll("model");
  const libraries = params.getAll("library");
  const files = params.getAll("file");
  const encodedParameters = params.getAll("params");
  if (!urls.length && !libraries.length && !files.length) return null;
  if (urls.length > 1 || libraries.length > 1 || files.length > 1 ||
      encodedParameters.length > 1 ||
      (urls.length && (libraries.length || files.length))) {
    throw new Error("Use one model URL or one library model per link.");
  }
  const parameters = encodedParameters.length
    ? decodeParameters(encodedParameters[0])
    : undefined;
  if (urls.length) {
    const input = urls[0];
    if (input.length > 2048) throw new Error("Model link is too long.");
    let url: URL;
    try { url = new URL(input); } catch { throw new Error("The linked model URL is invalid."); }
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password || url.port) {
      throw new Error("Model links must use HTTPS without credentials or custom ports.");
    }
    if (url.hash) throw new Error("Remove fragments from the model URL.");
    // Preserve remote query strings: direct raw SCAD hosts sometimes require them.
    if (!/\.scad(?:\.txt)?$/i.test(url.pathname) &&
      !["github.com", "www.github.com"].includes(url.hostname.toLowerCase())) {
      throw new Error("Link to a .scad file or a public GitHub project.");
    }
    return { kind: "url", url: url.href, ...(parameters ? { parameters } : {}) };
  }
  if (!libraries.length || !files.length || !libraries[0] || !files[0] ||
    !/^[a-z0-9][a-z0-9-]*$/.test(libraries[0]) || files[0].length > 1024 ||
    files[0].startsWith("/") || files[0].split("/").some((part) =>
      !part || part === "." || part === ".." || part.includes("\\") ||
      Array.from(part).some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127))) {
    throw new Error("The linked library model is invalid.");
  }
  return {
    kind: "library",
    repositoryId: libraries[0],
    path: files[0],
    ...(parameters ? { parameters } : {}),
  };
}

export function createViewerModelLink(link: ViewerModelLink, base = "https://viewer.notydesign.se/"): string {
  const url = new URL(base);
  url.search = "";
  url.hash = "";
  if (link.kind === "url") url.searchParams.set("model", link.url);
  else {
    url.searchParams.set("library", link.repositoryId);
    url.searchParams.set("file", link.path);
  }
  if (link.parameters && Object.keys(link.parameters).length) {
    url.searchParams.set("params", encodeParameters(link.parameters));
  }
  return url.href;
}
