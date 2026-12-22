import { describe, expect, it } from "vitest";
import { snapNoticeLabel } from "@/lib/snapNotice";

describe("snapNoticeLabel", () => {
  it("separates 'Snapped to' from the snap kind with a space", () => {
    expect(snapNoticeLabel("corner")).toBe("Snapped to corner");
    expect(snapNoticeLabel("edge")).toBe("Snapped to edge");
  });

  it("names the part in plain language, numbered from 1", () => {
    expect(snapNoticeLabel("corner", 0)).toBe("Snapped to corner on part 1");
    expect(snapNoticeLabel("edge", 2)).toBe("Snapped to edge on part 3");
    expect(snapNoticeLabel("corner", 0)).not.toContain("mesh shell");
  });

  it("omits a missing or invalid part index", () => {
    expect(snapNoticeLabel("corner", undefined)).toBe("Snapped to corner");
    expect(snapNoticeLabel("corner", Number.NaN)).toBe("Snapped to corner");
    expect(snapNoticeLabel("corner", -1)).toBe("Snapped to corner");
  });
});
