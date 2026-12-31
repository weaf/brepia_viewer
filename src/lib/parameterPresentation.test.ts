import { describe, expect, it } from "vitest";
import type { Parameter } from "@shared/types";
import {
  enumChoiceHint,
  formatParameterValue,
  humanizeEnumChoice,
  parameterMetaText,
  parameterUnit,
  includedPartsSummary,
  parameterDisplayLabel,
  translateKnownText,
} from "./parameterPresentation";

const param = (over: Partial<Parameter>): Parameter => ({
  name: "width",
  displayName: "Width",
  value: 10,
  defaultValue: 10,
  type: "number",
  ...over,
});

describe("parameterUnit", () => {
  it("gives angles degrees, percentages %, factors × and sizes mm", () => {
    expect(parameterUnit(param({ name: "branch_angle", displayName: "Branch Angle" }))).toBe("°");
    expect(parameterUnit(param({ name: "rotation", displayName: "Rotation" }))).toBe("°");
    expect(parameterUnit(param({ name: "infill_percent", displayName: "Infill Percent" }))).toBe("%");
    expect(parameterUnit(param({ name: "width_factor", displayName: "Width Factor" }))).toBe("×");
    expect(parameterUnit(param({ name: "diameter", displayName: "Diameter" }))).toBe("mm");
  });

  it("never labels ratios or counts as mm", () => {
    expect(parameterUnit(param({ name: "hole_ratio", displayName: "Hole Ratio" }))).toBe("");
    expect(parameterUnit(param({ name: "branch_count", displayName: "Branch Count" }))).toBe("");
    expect(parameterUnit(param({ name: "seed", displayName: "Seed" }))).toBe("");
  });
});

describe("formatParameterValue", () => {
  it("attaches the unit and spells out ratio percentages", () => {
    expect(formatParameterValue(param({ name: "diameter", displayName: "Diameter" }), 42)).toBe("42 mm");
    expect(formatParameterValue(param({ name: "angle", displayName: "Angle" }), 45)).toBe("45°");
    expect(formatParameterValue(param({ name: "hole_ratio", displayName: "Hole Ratio" }), 0.35)).toBe("0.35 (= 35%)");
    expect(formatParameterValue(param({ name: "hole_ratio", displayName: "Hole Ratio" }), 1.5)).toBe("1.5");
  });
});

describe("parameterMetaText", () => {
  it("shows declared range and original value in plain text", () => {
    const p = param({ name: "diameter", displayName: "Diameter", range: { min: 10, max: 200, step: 1 } });
    expect(parameterMetaText(p, 90)).toBe("Range 10–200 mm · Original 90 mm");
  });

  it("does not invent a range the source never declared", () => {
    expect(parameterMetaText(param({}), 10)).toBe("Original 10 mm");
    expect(parameterMetaText(param({}), undefined)).toBeNull();
  });
});

describe("humanizeEnumChoice", () => {
  it("turns raw identifiers into readable labels", () => {
    expect(humanizeEnumChoice("print_layout")).toBe("Print layout");
    expect(humanizeEnumChoice("assembled")).toBe("Assembled");
    expect(humanizeEnumChoice("flat")).toBe("Flat");
    expect(humanizeEnumChoice("flatPrint")).toBe("Flat print");
    expect(humanizeEnumChoice("2D")).toBe("2D");
    expect(humanizeEnumChoice(3)).toBe("3");
    expect(humanizeEnumChoice("liberation-fonts/LiberationSans-Bold.ttf")).toBe("Liberation Sans Bold");
  });

  it("keeps author labels that already read as prose", () => {
    expect(humanizeEnumChoice("print_layout", "Lay flat for printing")).toBe("Lay flat for printing");
    expect(humanizeEnumChoice("a", "print_layout")).toBe("Print layout");
  });
});

describe("enumChoiceHint", () => {
  it("explains layout choices and stays silent otherwise", () => {
    expect(enumChoiceHint("print_layout")).toContain("flat");
    expect(enumChoiceHint("assembled")).toContain("put together");
    expect(enumChoiceHint("hexagonal")).toBeNull();
  });
});

describe("print scope presentation", () => {
  const view = param({ name: "view", displayName: "Sign View", type: "string", value: "message", defaultValue: "desk",
    options: [{ value: "desk" }, { value: "message" }, { value: "stand" }] });
  it("labels the choice by its consequence", () => {
    expect(parameterDisplayLabel(view)).toBe("What to download / print");
    expect(parameterDisplayLabel(param({}))).toBe("Width");
  });
  it("spells out what the file contains", () => {
    expect(includedPartsSummary([view])).toContain("Only the message part");
    expect(includedPartsSummary([param({})])).toBeNull();
  });
  it("translates known Swedish preset text for display", () => {
    expect(translateKnownText("Du klarar det")).toBe("You can do it");
    expect(translateKnownText("Hello Maya")).toBe("Hello Maya");
  });
});
