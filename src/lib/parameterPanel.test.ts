import { describe, expect, it } from "vitest";
import type { Parameter } from "@shared/types";
import {
  baselineValueFor,
  filterParameters,
  groupParameters,
  isParameterChanged,
  parameterSearchMatch,
  shouldClearClampNotice,
  inactiveParameterReason,
  irrelevantGroupNames,
  organizeParameterGroups,
  isHiddenGroup,
} from "./parameterPanel";

const param = (over: Partial<Parameter>): Parameter => ({
  name: "width",
  displayName: "Width",
  value: 10,
  defaultValue: 10,
  type: "number",
  ...over,
});

describe("groupParameters", () => {
  it("groups by Customizer group in source order", () => {
    const groups = groupParameters([
      param({ name: "a", group: "" }),
      param({ name: "b", group: "Branches" }),
      param({ name: "c", group: "Branches" }),
      param({ name: "d", group: "Base" }),
      param({ name: "e", group: "Branches" }),
    ]);
    expect(groups.map((group) => group.name)).toEqual(["", "Branches", "Base"]);
    expect(groups[1].parameters.map((p) => p.name)).toEqual(["b", "c", "e"]);
  });
});

describe("filterParameters", () => {
  const parameters = [
    param({ name: "branch_length", displayName: "Branch Length", group: "Branches", description: "How far branches reach" }),
    param({ name: "base_radius", displayName: "Base Radius", group: "Base" }),
  ];
  it("matches name, group and description, all words required", () => {
    expect(filterParameters(parameters, "branch").map((p) => p.name)).toEqual(["branch_length"]);
    expect(filterParameters(parameters, "base radius").map((p) => p.name)).toEqual(["base_radius"]);
    expect(filterParameters(parameters, "reach").map((p) => p.name)).toEqual(["branch_length"]);
    expect(filterParameters(parameters, "branch radius")).toEqual([]);
    expect(filterParameters(parameters, "  ")).toEqual(parameters);
  });

  it("puts name matches before description-only matches", () => {
    const parameters = [
      param({ name: "wall", displayName: "Wall", group: "Shell", description: "Relative to the diameter" }),
      param({ name: "outer_diameter", displayName: "Outer Diameter", group: "Shell" }),
      param({ name: "rim", displayName: "Rim", group: "Top", description: "Diameter of the rim edge" }),
      param({ name: "inner_diameter", displayName: "Inner Diameter", group: "Shell" }),
    ];
    expect(filterParameters(parameters, "diameter").map((p) => p.name)).toEqual([
      "outer_diameter",
      "inner_diameter",
      "wall",
      "rim",
    ]);
    expect(parameterSearchMatch(parameters[0], "diameter")).toBe("description");
    expect(parameterSearchMatch(parameters[1], "diameter")).toBe("name");
    expect(parameterSearchMatch(parameters[1], "shell diameter")).toBe("name");
    expect(parameterSearchMatch(parameters[1], "rim")).toBeNull();
  });
});

describe("shouldClearClampNotice", () => {
  it("keeps the notice for the echo of the clamped commit", () => {
    // Typed 9999, committed the clamped 300, parent hands 300 back.
    expect(shouldClearClampNotice(90, 300, 300)).toBe(false);
  });

  it("clears the notice when reset/variant/history changes the value", () => {
    // Per-parameter reset back to the original 90.
    expect(shouldClearClampNotice(300, 90, 300)).toBe(true);
    // A variant or history version with yet another value.
    expect(shouldClearClampNotice(300, 120, 300)).toBe(true);
    // Vector parameters compare by value, not identity.
    expect(shouldClearClampNotice([300, 10], [90, 10], [300, 10])).toBe(true);
    expect(shouldClearClampNotice([90, 10], [300, 10], [300, 10])).toBe(false);
  });

  it("does nothing when the value did not change", () => {
    expect(shouldClearClampNotice(300, 300, 300)).toBe(false);
    expect(shouldClearClampNotice(90, 90, undefined)).toBe(false);
  });
});

describe("changed detection against the original baseline", () => {
  const baseline = {
    width: "10",
    label: "hello",
    flag: "true",
    size: "[20,30,40]",
  };
  it("reads scalar and vector baseline values back in type", () => {
    expect(baselineValueFor(param({}), baseline)).toBe(10);
    expect(baselineValueFor(param({ name: "label", type: "string", value: "x", defaultValue: "x" }), baseline)).toBe("hello");
    expect(baselineValueFor(param({ name: "flag", type: "boolean", value: false, defaultValue: false }), baseline)).toBe(true);
    expect(baselineValueFor(param({ name: "size[1]" }), baseline)).toBe(30);
    expect(baselineValueFor(param({ name: "missing" }), baseline)).toBeUndefined();
    expect(baselineValueFor(param({}), undefined)).toBeUndefined();
  });

  it("marks only values that differ from the original", () => {
    expect(isParameterChanged(param({ value: 10 }), baseline)).toBe(false);
    expect(isParameterChanged(param({ value: 12 }), baseline)).toBe(true);
    expect(isParameterChanged(param({ name: "size[0]", value: 20 }), baseline)).toBe(false);
    expect(isParameterChanged(param({ name: "size[0]", value: 21 }), baseline)).toBe(true);
    expect(isParameterChanged(param({ name: "new_param", value: 1 }), baseline)).toBe(false);
    expect(isParameterChanged(param({ value: 99 }), undefined)).toBe(false);
  });
});

describe("beginner relevance helpers", () => {
  it("recognises hidden groups", () => {
    expect(isHiddenGroup("Hidden")).toBe(true);
    expect(isHiddenGroup("Dimensions")).toBe(false);
  });
  it("marks groups for a theme that is not selected", () => {
    const parameters = [
      param({ name: "theme", displayName: "Theme", value: "unicorn", options: [{ value: "unicorn" }, { value: "spiderman", label: "Spider-Man" }] }),
      param({ name: "a", group: "Spider-Man graphics" }),
      param({ name: "b", group: "Unicorn graphics" }),
    ];
    expect([...irrelevantGroupNames(parameters)]).toEqual(["Spider-Man graphics"]);
  });
  it("explains fields with no effect while a switch is on", () => {
    const parameters = [
      param({ name: "auto_size", displayName: "Auto Size", value: true }),
      param({ name: "manual_width", displayName: "Manual Width (mm)" }),
    ];
    expect(inactiveParameterReason(parameters[1], parameters)).toMatch(/Auto size is on/);
    expect(inactiveParameterReason(parameters[0], parameters)).toBeNull();
  });
});

describe("organizeParameterGroups", () => {
  it("puts text and size in Main settings first, even from a not-needed group", () => {
    const parameters = [
      param({ name: "view", displayName: "Sign View", group: "Model", type: "string", value: "desk", defaultValue: "desk", options: [{ value: "desk" }, { value: "message" }] }),
      param({ name: "custom_message", displayName: "Custom Message", group: "Message", type: "string", value: "Anna", defaultValue: "Anna" }),
      param({ name: "desk_width", displayName: "Desk Width", group: "Desk", value: 116, defaultValue: 116 }),
      param({ name: "secret", displayName: "Secret", group: "Hidden" }),
    ];
    const organized = organizeParameterGroups(parameters);
    expect(organized.main.name).toBe("Main settings");
    expect(organized.main.parameters.map((p) => p.name)).toEqual(["custom_message", "desk_width"]);
    expect(organized.advanced.map((g) => g.name)).toEqual(["Hidden"]);
    expect(irrelevantGroupNames(parameters).has("Message")).toBe(false);
  });
  it("promotes the first ordinary group when there is no text or size", () => {
    const organized = organizeParameterGroups([
      param({ name: "teeth", displayName: "Teeth", group: "Gear" }),
      param({ name: "secret", displayName: "Secret", group: "Hidden" }),
    ]);
    expect(organized.main.name).toBe("Main settings");
    expect(organized.main.parameters.map((p) => p.name)).toEqual(["teeth"]);
  });
});
