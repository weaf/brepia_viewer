import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatStorageBytes,
  getStorageStatus,
  requestPersistentStorage,
} from "./storageStatus";

function stubStorage(storage: unknown) {
  vi.stubGlobal("navigator", { storage });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("storageStatus", () => {
  it("reports usage, quota and near-quota state", async () => {
    stubStorage({
      estimate: async () => ({ usage: 900, quota: 1000 }),
      persisted: async () => true,
    });
    await expect(getStorageStatus()).resolves.toEqual({
      usageBytes: 900,
      quotaBytes: 1000,
      usedPercent: 90,
      persisted: true,
      nearQuota: true,
    });
  });

  it("degrades to unknown values without the Storage API", async () => {
    stubStorage(undefined);
    await expect(getStorageStatus()).resolves.toEqual({
      usageBytes: null,
      quotaBytes: null,
      usedPercent: null,
      persisted: null,
      nearQuota: false,
    });
    await expect(requestPersistentStorage()).resolves.toBe(false);
  });

  it("requests persistence only when not already persisted", async () => {
    const persist = vi.fn(async () => true);
    stubStorage({ persisted: async () => false, persist });
    await expect(requestPersistentStorage()).resolves.toBe(true);
    expect(persist).toHaveBeenCalledOnce();

    stubStorage({ persisted: async () => true, persist });
    await expect(requestPersistentStorage()).resolves.toBe(true);
    expect(persist).toHaveBeenCalledOnce();
  });

  it("formats byte counts for the gallery indicator", () => {
    expect(formatStorageBytes(null)).toBe("unknown");
    expect(formatStorageBytes(512)).toBe("512 B");
    expect(formatStorageBytes(1536)).toBe("1.5 KiB");
    expect(formatStorageBytes(5 * 1024 * 1024)).toBe("5.0 MiB");
  });
});
