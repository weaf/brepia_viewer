import { describe, expect, it } from "vitest";
import type { Parameter } from "@shared/types";
import {
  baselineValueFor,
  filterParameters,
  groupParameters,
  isParameterChanged,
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
