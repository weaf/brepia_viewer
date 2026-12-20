import { describe, expect, it } from "vitest";
import {
  ONBOARDING_STORAGE_KEY,
  dismissOnboarding,
  isOnboardingDismissed,
} from "./onboarding";

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe("onboarding dismissal", () => {
  it("shows onboarding until dismissed, then remembers it", () => {
    const storage = fakeStorage();
    expect(isOnboardingDismissed(storage)).toBe(false);
    dismissOnboarding(storage);
    expect(storage.data.get(ONBOARDING_STORAGE_KEY)).toBe("1");
    expect(isOnboardingDismissed(storage)).toBe(true);
  });

  it("tolerates unavailable storage", () => {
    const broken = {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("denied"); },
    };
    expect(isOnboardingDismissed(broken)).toBe(false);
    expect(() => dismissOnboarding(broken)).not.toThrow();
    expect(isOnboardingDismissed(undefined)).toBe(false);
  });
});
