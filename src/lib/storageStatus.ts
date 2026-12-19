export type StorageStatus = {
  usageBytes: number | null;
  quotaBytes: number | null;
  /** 0-100, or null when the browser does not report usage/quota. */
  usedPercent: number | null;
  persisted: boolean | null;
  /** True when usage is close enough to quota that a backup is urgent. */
  nearQuota: boolean;
};

const NEAR_QUOTA_PERCENT = 80;

type StorageManagerLike = {
  estimate?: () => Promise<{ usage?: number; quota?: number }>;
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
};

function storageManager(): StorageManagerLike | null {
  if (typeof navigator === "undefined") return null;
  return (navigator as Navigator & { storage?: StorageManagerLike }).storage ?? null;
}

/**
 * Ask the browser to keep local projects instead of evicting them under
 * storage pressure. Safe to call repeatedly; resolves false when the
 * browser does not support or does not grant persistent storage.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  const storage = storageManager();
  if (!storage?.persist) return false;
  try {
    if (storage.persisted && (await storage.persisted())) return true;
    return await storage.persist();
  } catch {
    return false;
  }
}

export async function getStorageStatus(): Promise<StorageStatus> {
  const storage = storageManager();
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  let persisted: boolean | null = null;
  try {
    const estimate = await storage?.estimate?.();
    if (typeof estimate?.usage === "number") usageBytes = estimate.usage;
    if (typeof estimate?.quota === "number" && estimate.quota > 0) {
      quotaBytes = estimate.quota;
    }
  } catch {
    // Status is advisory only; never block the gallery on it.
  }
  try {
    if (storage?.persisted) persisted = await storage.persisted();
  } catch {
    persisted = null;
  }
  const usedPercent =
    usageBytes !== null && quotaBytes !== null
      ? Math.min(100, (usageBytes / quotaBytes) * 100)
      : null;
  return {
    usageBytes,
    quotaBytes,
    usedPercent,
    persisted,
    nearQuota: usedPercent !== null && usedPercent >= NEAR_QUOTA_PERCENT,
  };
}

export function formatStorageBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return "unknown";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}
