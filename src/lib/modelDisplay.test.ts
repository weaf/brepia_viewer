import { describe, expect, it } from "vitest";
import {
  modelCategoryLabel,
  modelDisplayName,
  isBetaOrExperimental,
  modelMatchesSearch,
  modelPurpose,
  modelSearchScore,
  modelIntentCategory,
  modelWhatYouCanChange,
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
  it("corrects the misspelled Halloween folder", () => {
    expect(modelCategoryLabel("Parametric designs / Haloween_pumpkin")).toBe(
      "Halloween Pumpkin",
    );
    expect(modelDisplayName("Haloween_pumpkin")).toBe("Halloween Pumpkin");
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
  it("finds the Halloween pumpkin by its corrected spelling", () => {
    const pumpkin = {
      name: "Pumpa 2",
      category: "Parametric designs / Haloween_pumpkin",
      path: "Haloween_pumpkin/Pumpa_2.scad",
    };
    expect(modelMatchesSearch(pumpkin, "halloween")).toBe(true);
    expect(modelMatchesSearch(pumpkin, "halloween pumpkin")).toBe(true);
    expect(modelMatchesSearch(pumpkin, "pumpkin")).toBe(true);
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
  it("never puts the sign purpose on unrelated models via the repository label", () => {
    // Every real category is prefixed with "Parametric designs", which
    // contains "sign" as a substring — that must not describe the model.
    const balloon = { name: "baloon", category: "Parametric designs / Baloon" };
    const box = { name: "Låda V4", category: "Parametric designs / Box" };
    const pumpkin = { name: "Pumpa 2", category: "Parametric designs / Haloween_pumpkin" };
    expect(modelPurpose(balloon)).not.toContain("words");
    expect(modelPurpose(box)).toContain("box");
    expect(modelPurpose(pumpkin)).toContain("seasonal");
    expect(modelPurpose({ name: "themed sign", category: "Parametric designs / Sign" }))
      .toContain("words");
  });
});

describe("intent categories", () => {
  it("groups by use, not by model name", () => {
    expect(modelIntentCategory({ name: "themed sign", category: "Parametric designs / Sign" })).toBe("Signs & name tags");
    expect(modelIntentCategory({ name: "Elfa Shelf Bracket 8 7", category: "Parametric designs / Elfa" })).toBe("Practical parts");
    expect(modelIntentCategory({ name: "ball buddies", category: "Parametric designs / Ball" })).toBe("Figures & toys");
    expect(modelIntentCategory({ name: "Pumpa 2", category: "Parametric designs / Haloween_pumpkin" })).toBe("Home & seasonal");
  });
  it("never falls back to the vague options line for known kinds", () => {
    expect(modelWhatYouCanChange({ name: "key ring", category: "Key" })).toContain("text");
    expect(modelWhatYouCanChange({ name: "isolator", category: "Isolator" })).toContain("fit");
  });
});
