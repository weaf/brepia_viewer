import { describe, expect, it } from "vitest";
import {
  modelCategoryLabel,
  modelDisplayName,
  modelMatchesSearch,
  modelSearchScore,
} from "./modelDisplay";

describe("modelDisplayName", () => {
  it("fixes known misspellings for display only", () => {
    expect(modelDisplayName("baloon")).toBe("Balloon");
  });
  it("humanises separators and capitalises the first word", () => {
    expect(modelDisplayName("themed_sign")).toBe("Themed sign");
    expect(modelDisplayName("kropp4")).toBe("Body 4");
    expect(modelDisplayName("Haloween box")).toBe("Halloween box");
    expect(modelDisplayName("Låda V4")).toBe("Box V4");
    expect(modelDisplayName("Pumpa 2")).toBe("Pumpkin 2");
    expect(modelDisplayName("Bighero")).toBe("Big Hero");
    expect(modelDisplayName("key ring")).toBe("Key ring");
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
