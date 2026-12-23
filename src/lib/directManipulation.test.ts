import { describe, expect, it } from "vitest";
import type { Parameter } from "@shared/types";
import {
  clampDimensionValue,
  dimensionAxisForParameter,
  dimensionHandles,
  dimensionValueFromDrag,
} from "./directManipulation";

function param(overrides: Partial<Parameter>): Parameter {
  return {
    name: "diameter",
    displayName: "Diameter",
    value: 90,
    defaultValue: 90,
    type: "number",
    range: { min: 10, max: 300, step: 1 },
    ...overrides,
  };
}

describe("dimensionAxisForParameter", () => {
  it("identifies plain main dimensions", () => {
    expect(dimensionAxisForParameter(param({}))).toBe("x");
    expect(dimensionAxisForParameter(param({ name: "width", displayName: "Width" }))).toBe("x");
    expect(dimensionAxisForParameter(param({ name: "height", displayName: "Height" }))).toBe("z");
    expect(dimensionAxisForParameter(param({ name: "depth", displayName: "Depth" }))).toBe("y");
    expect(dimensionAxisForParameter(param({ name: "length", displayName: "Length" }))).toBe("y");
    expect(
      dimensionAxisForParameter(param({ name: "overall_width_mm", displayName: "Overall width" })),
    ).toBe("x");
    expect(
      dimensionAxisForParameter(param({ name: "totalHeight", displayName: "Total height" })),
    ).toBe("z");
  });

  it("never guesses ambiguous parameters", () => {
    expect(
      dimensionAxisForParameter(param({ name: "branch_width", displayName: "Branch width" })),
    ).toBeNull();
    expect(
      dimensionAxisForParameter(param({ name: "wall_thickness", displayName: "Wall thickness" })),
    ).toBeNull();
    expect(
      dimensionAxisForParameter(param({ name: "slot_clearance", displayName: "Slot clearance" })),
    ).toBeNull();
    expect(
      dimensionAxisForParameter(param({ name: "hub_diameter", displayName: "Hub diameter" })),
    ).toBeNull();
  });

  it("requires a numeric mm parameter with a declared range", () => {
    expect(dimensionAxisForParameter(param({ range: undefined }))).toBeNull();
    expect(dimensionAxisForParameter(param({ range: { min: 10 } }))).toBeNull();
    expect(dimensionAxisForParameter(param({ type: "string", value: "90" }))).toBeNull();
    expect(
      dimensionAxisForParameter(
        param({ name: "height_ratio", displayName: "Height ratio", value: 0.5, range: { min: 0, max: 1 } }),
      ),
    ).toBeNull();
  });
});

describe("dimensionHandles", () => {
  it("keeps at most one handle per axis", () => {
    const handles = dimensionHandles([
      param({}),
      param({ name: "width", displayName: "Width" }),
      param({ name: "height", displayName: "Height", value: 20 }),
      param({ name: "seed", displayName: "Seed", value: 3 }),
    ]);
    expect(handles.map((handle) => handle.axis)).toEqual(["x", "z"]);
    expect(handles[0].parameter.name).toBe("diameter");
  });

  it("returns no handles when nothing is safely identifiable", () => {
    expect(
      dimensionHandles([param({ name: "branch_width", displayName: "Branch width" })]),
    ).toEqual([]);
  });
});

describe("drag value mapping", () => {
  const handle = dimensionHandles([param({})])[0];

  it("grows the dimension by twice the edge movement (centred model)", () => {
    expect(dimensionValueFromDrag(handle, 90, 5)).toBe(100);
    expect(dimensionValueFromDrag(handle, 90, -5)).toBe(80);
  });

  it("clamps to the declared range", () => {
    expect(dimensionValueFromDrag(handle, 90, 1000)).toBe(300);
    expect(dimensionValueFromDrag(handle, 90, -1000)).toBe(10);
  });

  it("snaps to the parameter step", () => {
    const stepped = { ...handle, step: 5 };
    expect(clampDimensionValue(stepped, 92)).toBe(90);
    expect(clampDimensionValue(stepped, 93)).toBe(95);
  });
});
