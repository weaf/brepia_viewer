/**
 * Plain-language label for a measurement snap, e.g.
 * "Snapped to corner on part 2". Built as one string so the spacing
 * cannot be lost between JSX text and an interpolated value, and the
 * internal "mesh shell" jargon (and its 0-based index) never reaches
 * the user: shells are the model's connected parts, numbered from 1
 * like the part picker elsewhere in the viewer.
 */
export function snapNoticeLabel(
  kind: "corner" | "edge",
  shellIndex?: number,
): string {
  const part =
    shellIndex !== undefined && Number.isFinite(shellIndex) && shellIndex >= 0
      ? ` on part ${Math.floor(shellIndex) + 1}`
      : "";
  return `Snapped to ${kind}${part}`;
}
