import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import type { Parameter } from "@shared/types";
import { ParametersPanel } from "./ParametersPanel";
import { ColorPicker } from "./ColorPicker";

const param = (over: Partial<Parameter>): Parameter => ({
  name: "width",
  displayName: "Width",
  value: 10,
  defaultValue: 10,
  type: "number",
  ...over,
});

const noop = () => undefined;

describe("ParametersPanel", () => {
  it("shows Customizer groups with counts and changed badges", () => {
    const html = renderToString(
      <ParametersPanel
        parameters={[
          param({ name: "branch_length", displayName: "Branch Length", group: "Branches", value: 30, defaultValue: 30 }),
          param({ name: "branch_width", displayName: "Branch Width", group: "Branches" }),
          param({ name: "base_radius", displayName: "Base Radius", group: "Base" }),
        ]}
        baseline={{ branch_length: "20", branch_width: "10", base_radius: "10" }}
        onCommit={noop}
        onResetParameter={noop}
        onResetAll={noop}
      />,
    );
    expect(html).toContain("Branches");
    expect(html).toContain("Base");
    expect(html).toContain("1 changed");
    expect(html).toContain("Reset 1 changed");
    expect(html).toContain('aria-label="Reset Branch Length to its original value"');
    expect(html.replace(/<!-- -->/g, "")).toContain("Branch Length changed from its original value");
  });

  it("offers search for long parameter lists", () => {
    const parameters = Array.from({ length: 12 }, (_, index) =>
      param({ name: `p${index}`, displayName: `Param ${index}`, group: "All" }),
    );
    const html = renderToString(
      <ParametersPanel
        parameters={parameters}
        onCommit={noop}
        onResetParameter={noop}
        onResetAll={noop}
      />,
    );
    expect(html).toContain('aria-label="Search parameters"');
    // No baseline: no changed marking or reset is invented.
    expect(html).not.toContain("Reset all");
    expect(html).not.toContain("changed from its original");
  });

  it("keeps a short ungrouped list flat without search", () => {
    const html = renderToString(
      <ParametersPanel
        parameters={[param({})]}
        baseline={{ width: "10" }}
        onCommit={noop}
        onResetParameter={noop}
        onResetAll={noop}
      />,
    );
    expect(html).not.toContain('aria-label="Search parameters"');
    expect(html).not.toContain("General");
    expect(html).toContain("Reset all");
  });

  it("names sliders, color inputs and switches after their parameter", () => {
    const html = renderToString(
      <ParametersPanel
        parameters={[
          param({ name: "diameter", displayName: "Diameter", value: 90, defaultValue: 90 }),
          param({
            name: "body_color",
            displayName: "Body Color",
            type: "string",
            value: "#FF0000",
            defaultValue: "#FF0000",
          }),
          param({
            name: "rounded",
            displayName: "Rounded",
            type: "boolean",
            value: true,
            defaultValue: true,
          }),
          param({
            name: "size",
            displayName: "Size",
            type: "number[]",
            value: [10, 20],
            defaultValue: [10, 20],
          }),
        ]}
        onCommit={noop}
        onResetParameter={noop}
        onResetAll={noop}
      />,
    );
    expect(html).toContain('aria-label="Diameter slider"');
    expect(html).toContain('aria-label="Body Color"');
    const picker = renderToString(
      <ColorPicker label="Body Color" color="#FF0000" onChange={noop} />,
    );
    expect(picker).toContain(
      'aria-label="Toggle color picker for Body Color, currently #FF0000"',
    );
    expect(picker).toContain('aria-label="Body Color hex color"');
    expect(html).toContain('aria-label="Rounded"');
    expect(html).toContain('aria-label="Size 1 slider"');
    expect(html).toContain('aria-label="Size 2"');
  });
});
