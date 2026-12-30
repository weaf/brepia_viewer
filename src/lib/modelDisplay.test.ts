import { describe, expect, it } from "vitest";
import {
  modelCategoryLabel,
  modelDisplayName,
  isBetaOrExperimental,
  modelMatchesSearch,
  modelPurpose,
  modelSearchScore,
} from "./modelDisplay";

describe("modelDisplayName", () => {
  it("fixes known misspellings for display only", () => {
    expect(modelDisplayName("baloon")).toBe("Balloon");
  });
  it("humanises separators and capitalises the first word", () => {
    expect(modelDisplayName("themed_sign")).toBe("Themed Sign");
    expect(modelDisplayName("kropp4")).toBe("Body 4");
    expect(modelDisplayName("Haloween box")).toBe("Halloween Box");
    expect(modelDisplayName("Låda V4")).toBe("Box V4");
    expect(modelDisplayName("Pumpa 2")).toBe("Pumpkin 2");
    expect(modelDisplayName("Bighero")).toBe("Big Hero");
    expect(modelDisplayName("key ring")).toBe("Key Ring");
    expect(modelDisplayName("Bighero megabot")).toBe("Big Hero Megabot");
    expect(modelDisplayName("Haloween pumpkin")).toBe("Halloween Pumpkin");
  });
});

describe("modelCategoryLabel", () => {
  it("shows the folder, not the repository path", () => {
    expect(modelCategoryLabel("Parametric designs / Sign")).toBe("Sign");
  });
});

describe("model search ranking", () => {
  const sign = { name: "themed sign", category: "Parametric designs / Sign", path: "sign/themed_sign.scad" };
  const lamp = { name: "lamp", category: "Parametric designs / Lamp", path: "lamp/lamp.scad" };
  it("matches whole words, not substrings inside design", () => {
    expect(modelMatchesSearch(sign, "sign")).toBe(true);
    expect(modelMatchesSearch(lamp, "sign")).toBe(false);
  });
  it("ranks name matches above category matches", () => {
    expect(modelSearchScore(sign, "sign")).toBeGreaterThan(
      modelSearchScore({ name: "hook", category: "Parametric designs / Sign", path: "sign/hook.scad" }, "sign"),
    );
  });
  it("requires every token to match", () => {
    expect(modelMatchesSearch(sign, "themed sign")).toBe(true);
    expect(modelMatchesSearch(sign, "themed lamp")).toBe(false);
  });
});

describe("gallery helpers", () => {
  it("flags beta and experimental entries", () => {
    expect(isBetaOrExperimental({ name: "flower pot beta", category: "Pot", path: "pot/beta.scad" })).toBe(true);
    expect(isBetaOrExperimental({ name: "themed sign", category: "Sign", path: "sign/themed_sign.scad" })).toBe(false);
  });
  it("gives signs a purpose line", () => {
    expect(modelPurpose({ name: "themed sign", category: "Sign" })).toContain("words");
  });
});
