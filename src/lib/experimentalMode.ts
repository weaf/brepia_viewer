// Fail closed when a stored value is unknown or from an older experiment.
export function readExperimentalMode(value: string | null): boolean {
  return value === "true";
}
