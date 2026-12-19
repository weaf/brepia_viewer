import { describe, expect, it } from "vitest";
import { applyLinkParameters } from "./applyLinkParameters";

const source = [
  "// Width",
  "width = 30; // [10:1:100]",
  'label = "box";',
  "rounded = false;",
  "cube([width, 10, 10]);",
].join("\n");

describe("applyLinkParameters", () => {
  it("applies known typed values and reports skipped ones", () => {
    const result = applyLinkParameters(source, {
      width: 42,
      label: "låda",
      rounded: true,
      missing: 1,
    });
    expect(result.applied).toEqual(["width", "label", "rounded"]);
    expect(result.skipped).toEqual(["missing"]);
    expect(result.code).toContain("width = 42;");
    expect(result.code).toContain('label = "låda";');
    expect(result.code).toContain("rounded = true;");
  });

  it("skips type-mismatched values instead of guessing", () => {
    const result = applyLinkParameters(source, { width: "wide" });
    expect(result.applied).toEqual([]);
    expect(result.skipped).toEqual(["width"]);
    expect(result.code).toBe(source);
  });
});
