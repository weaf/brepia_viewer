import { describe, expect, it } from "vitest";
import {
  OPENSCAD_EXPORT_FORMATS,
  PRINTING_EXPORT_FORMAT_IDS,
  otherExportFormats,
  printingExportGuidance,
} from "./openScadExportFormats";

describe("export format grouping", () => {
  it("keeps printing formats out of Other formats", () => {
    const otherIds = otherExportFormats().map((format) => format.id);
    for (const id of PRINTING_EXPORT_FORMAT_IDS) expect(otherIds).not.toContain(id);
  });

  it("puts debug formats under Other formats and hides disabled ones", () => {
    const otherIds = otherExportFormats().map((format) => format.id);
    expect(otherIds).toEqual(expect.arrayContaining(["nefdbg", "ast", "term", "echo"]));
    expect(otherIds).not.toContain("pdf");
    expect(otherIds).not.toContain("png");
  });

  it("covers every enabled format exactly once across both groups", () => {
    const enabled = OPENSCAD_EXPORT_FORMATS.filter((f) => f.enabled).map((f) => f.id);
    const grouped = [...PRINTING_EXPORT_FORMAT_IDS, ...otherExportFormats().map((f) => f.id)];
    expect([...grouped].sort()).toEqual([...enabled].sort());
  });
});

describe("export menu guidance", () => {
  it("recommends exactly one printing choice, preserving filament assignment", () => {
    const cases = [
      { gradientActive: false, hasModelColors: false, expected: ["3mf"] },
      { gradientActive: false, hasModelColors: true, expected: ["orca3mf"] },
      { gradientActive: true, hasModelColors: false, expected: ["3mf"] },
      { gradientActive: true, hasModelColors: true, expected: ["3mf"] },
    ] as const;
    for (const { gradientActive, hasModelColors, expected } of cases) {
      const recommended = PRINTING_EXPORT_FORMAT_IDS.filter(
        (id) => printingExportGuidance(id, gradientActive, hasModelColors).recommended,
      );
      expect(recommended).toEqual(expected);
    }
  });

  it("says every 3MF carries colors and only .STL loses them", () => {
    expect(printingExportGuidance("3mf", false, true).description).toMatch(/standard color data/);
    expect(printingExportGuidance("3mf", false, true).description).not.toMatch(/single color/);
    expect(printingExportGuidance("stl", false).description).toMatch(/colors are lost/);
    expect(printingExportGuidance("orca3mf", false, true).description).toMatch(/filament painting/);
    expect(printingExportGuidance("orcaparts3mf", false, true).description).toMatch(/colored parts/);
  });

  it("describes the gradient .3MF as physical gradient colors", () => {
    expect(printingExportGuidance("3mf", true).description).toMatch(/Physical gradient/);
    expect(printingExportGuidance("3mf", true).description).not.toMatch(/single color/);
  });

  it("gives every enabled format a distinct, non-empty description", () => {
    const descriptions = OPENSCAD_EXPORT_FORMATS.filter((f) => f.enabled).map(
      (f) => f.description,
    );
    expect(descriptions.every((d) => d.trim().length > 0)).toBe(true);
    expect(new Set(descriptions).size).toBe(descriptions.length);
  });
});
