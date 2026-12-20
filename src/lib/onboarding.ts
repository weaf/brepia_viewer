export const ONBOARDING_STORAGE_KEY = "brepia-onboarding-dismissed";

/** True once the visitor has dismissed the gallery onboarding card. */
export function isOnboardingDismissed(
  storage: Pick<Storage, "getItem"> | undefined =
    typeof window === "undefined" ? undefined : window.localStorage,
): boolean {
  try {
    return storage?.getItem(ONBOARDING_STORAGE_KEY) === "1";
  } catch {
    // Storage may be unavailable (private mode); show onboarding then.
    return false;
  }
}

export function dismissOnboarding(
  storage: Pick<Storage, "setItem"> | undefined =
    typeof window === "undefined" ? undefined : window.localStorage,
): void {
  try {
    storage?.setItem(ONBOARDING_STORAGE_KEY, "1");
  } catch {
    // Best-effort: the card still hides for this session via state.
  }
}
