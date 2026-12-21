/** Visible file label: only the .scad model name, never the folder path. */
export function projectFileBasename(path: string): string {
  return path.split('/').filter(Boolean).at(-1) ?? path;
}
