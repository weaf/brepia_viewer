export type RecentModelEntry =
  | { kind: "upload"; id: string; name: string }
  | { kind: "built-in"; repositoryId: string; path: string; name: string };

export const RECENT_MODELS_STORAGE_KEY = "brepia-recent-models";
export const RECENT_MODELS_MAX = 8;

export function recentModelKey(entry: RecentModelEntry): string {
  return entry.kind === "upload"
    ? `upload:${entry.id}`
    : `built-in:${entry.repositoryId}:${entry.path}`;
}

/** Most recent first, deduplicated, capped. Pure so it can be unit tested. */
export function addRecentModel(
  entries: readonly RecentModelEntry[],
  entry: RecentModelEntry,
  max = RECENT_MODELS_MAX,
): RecentModelEntry[] {
  const key = recentModelKey(entry);
  return [entry, ...entries.filter((item) => recentModelKey(item) !== key)].slice(0, max);
}

function isRecentModelEntry(value: unknown): value is RecentModelEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  if (typeof entry.name !== "string") return false;
  if (entry.kind === "upload") return typeof entry.id === "string";
  if (entry.kind === "built-in") {
    return typeof entry.repositoryId === "string" && typeof entry.path === "string";
  }
  return false;
}

export function parseRecentModels(raw: string | null): RecentModelEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    return parsed.filter(isRecentModelEntry).filter((entry) => {
      const key = recentModelKey(entry);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, RECENT_MODELS_MAX);
  } catch {
    return [];
  }
}

export function loadRecentModels(): RecentModelEntry[] {
  try {
    return parseRecentModels(window.localStorage.getItem(RECENT_MODELS_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function recordRecentModel(entry: RecentModelEntry): RecentModelEntry[] {
  const next = addRecentModel(loadRecentModels(), entry);
  try {
    window.localStorage.setItem(RECENT_MODELS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage may be unavailable (private mode/quota); recents are best-effort.
  }
  return next;
}
