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
  it("shows Main settings first with a single changed count", () => {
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
    expect(html).toContain("Main settings");
    expect(html).toContain("Base");
    expect(html.match(/1 changed/g)).toHaveLength(1);
    expect(html).toContain("Reset 1 changed");
    expect(html).toContain('aria-label="Reset Branch Length to its original value"');
    // Reset appears only on the changed row, not as inactive noise.
    expect(html).not.toContain('aria-label="Reset Branch Width to its original value"');
    expect(html).not.toContain(">Changed</span>");
    // Only the first group starts open; the rest start collapsed.
    expect(html.match(/<details[^>]* open/g)).toHaveLength(1);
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
    expect(html).toContain('aria-label="Search settings"');
    expect(html).not.toContain("Changed only");
    // No baseline: no changed marking or reset is invented.
    expect(html).not.toContain("Reset all");
    expect(html).not.toContain("changed from its original");
  });

  it("shows a short list under Main settings without search", () => {
    const html = renderToString(
      <ParametersPanel
        parameters={[param({})]}
        baseline={{ width: "10" }}
        onCommit={noop}
        onResetParameter={noop}
        onResetAll={noop}
      />,
    );
    expect(html).not.toContain('aria-label="Search settings"');
    expect(html).toContain("Main settings");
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

  it("shows unit, range, original, steppers and humanised choices", () => {
    const html = renderToString(
      <ParametersPanel
        parameters={[
          param({ name: "diameter", displayName: "Diameter", value: 90, defaultValue: 90, range: { min: 10, max: 200, step: 1 } }),
          param({ name: "branch_angle", displayName: "Branch Angle", value: 45, defaultValue: 45 }),
          param({
            name: "layout",
            displayName: "Layout",
            type: "string",
            value: "print_layout",
            defaultValue: "print_layout",
            options: [
              { value: "assembled" },
              { value: "print_layout" },
            ],
          }),
        ]}
        baseline={{ diameter: "90", branch_angle: "45", layout: "assembled" }}
        onCommit={noop}
        onResetParameter={noop}
        onResetAll={noop}
      />,
    );
    expect(html).toContain("Range 10–200 mm · Original 90 mm");
    expect(html).toContain("Original 45°");
    expect(html).toContain('aria-label="Decrease Diameter"');
    expect(html).toContain('aria-label="Increase Diameter"');
    expect(html).toContain('aria-valuetext="90 mm"');
    expect(html).toContain(">Print layout</option>");
    expect(html).toContain(">Assembled</option>");
    expect(html).toContain("All parts laid out flat, ready to print.");
    expect(html).toContain("What to download / print");
    expect(html).toContain("Original Assembled");
    expect(html).not.toContain("print_layout</option>");
  });

  it("offers a Changed only filter on long lists with a baseline", () => {
    const parameters = Array.from({ length: 12 }, (_, index) =>
      param({ name: `p${index}`, displayName: `Param ${index}`, group: "All" }),
    );
    const html = renderToString(
      <ParametersPanel
        parameters={parameters}
        baseline={Object.fromEntries(parameters.map((entry) => [entry.name, "10"]))}
        onCommit={noop}
        onResetParameter={noop}
        onResetAll={noop}
      />,
    );
    expect(html).toContain("Changed only");
    expect(html).toContain('aria-pressed="false"');
  });
});
