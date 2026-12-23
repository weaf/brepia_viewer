import { describe, expect, it } from "vitest";
import {
  THUMBNAIL_RENDERER_REVISION,
  thumbnailCacheRevision,
  thumbnailPriorityDistance,
} from "./useModelThumbnails";

describe("thumbnail cache revision", () => {
  it("bakes the renderer generation into the model revision", () => {
    expect(thumbnailCacheRevision("tree:v1")).toBe(
      `tree:v1|${THUMBNAIL_RENDERER_REVISION}`,
    );
    expect(thumbnailCacheRevision("tree:v1")).not.toBe(
      thumbnailCacheRevision("tree:v2"),
    );
  });
});

describe("thumbnail queue priority", () => {
  it("renders on-screen and near-screen cards before far ones", () => {
    expect(thumbnailPriorityDistance({ top: 100, bottom: 300 }, 844)).toBe(0);
    expect(thumbnailPriorityDistance({ top: 900, bottom: 1100 }, 844)).toBe(0);
    expect(
      thumbnailPriorityDistance({ top: 2000, bottom: 2200 }, 844),
    ).toBeGreaterThan(
      thumbnailPriorityDistance({ top: 1200, bottom: 1400 }, 844),
    );
    expect(thumbnailPriorityDistance(undefined, 844)).toBe(
      Number.MAX_SAFE_INTEGER,
    );
  });
});
