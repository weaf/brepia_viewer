/**
 * Remember which model is open in this tab session so an update
 * reload (or any reload) returns to the model instead of dropping
 * the user back in the gallery wondering where their work went.
 * Session storage only: a new tab/visit starts in the gallery.
 */
export const OPEN_MODEL_SESSION_KEY = "brepia-open-model";

export function rememberOpenModel(
  storage: Pick<Storage, "setItem"> | null,
  modelId: string | null,
): void {
  try {
    if (modelId) storage?.setItem(OPEN_MODEL_SESSION_KEY, modelId);
  } catch {
    // Storage can be unavailable; restoring is a nicety, never a blocker.
  }
}

export function forgetOpenModel(
  storage: Pick<Storage, "removeItem"> | null,
): void {
  try {
    storage?.removeItem(OPEN_MODEL_SESSION_KEY);
  } catch {
    // See above.
  }
}

export function readOpenModelId(
  storage: Pick<Storage, "getItem"> | null,
): string | null {
  try {
    return storage?.getItem(OPEN_MODEL_SESSION_KEY) || null;
  } catch {
    return null;
  }
}
