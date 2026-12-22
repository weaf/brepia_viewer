/**
 * Gallery thumbnail presentation helpers.
 *
 * Thumbnails are rendered at runtime by compiling each model once and are
 * then cached locally, so a card can legitimately be in one of three
 * states: still rendering, rendered, or failed (for example a model that
 * does not compile within the limits). The fallback for the non-rendered
 * states is a deliberate, labelled placeholder — deterministic per model
 * name — instead of a bare generic cube that looks like a broken image
 * next to real previews.
 */
export type ThumbnailStatus = "loading" | "failed";

/** Deterministic hue (0–359) for a model's placeholder gradient. */
export function thumbnailHue(name: string): number {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
  }
  return hash % 360;
}

/** Up to two initials from the model name, for the placeholder. */
export function thumbnailInitials(name: string): string {
  const words = name
    .replace(/\.[a-z0-9]+$/i, "")
    .split(/[^a-zA-Z0-9åäöÅÄÖ]+/)
    .filter(Boolean);
  if (words.length === 0) return "?";
  return words
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
}

export function thumbnailStatusLabel(
  status: ThumbnailStatus | undefined,
): string {
  if (status === "loading") return "Rendering preview…";
  if (status === "failed") return "Preview unavailable — open the model";
  return "Preview loads when visible";
}
