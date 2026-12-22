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
  it("recommends exactly one printing choice: .3MF, in both modes", () => {
    for (const gradientActive of [false, true]) {
      const recommended = PRINTING_EXPORT_FORMAT_IDS.filter(
        (id) => printingExportGuidance(id, gradientActive).recommended,
      );
      expect(recommended).toEqual(["3mf"]);
    }
  });

  it("says plain .3MF and .STL lose model colors, Orca variants keep them", () => {
    expect(printingExportGuidance("3mf", false).description).toMatch(/single color/);
    expect(printingExportGuidance("3mf", false).description).toMatch(/Orca Color/);
    expect(printingExportGuidance("stl", false).description).toMatch(/colors are lost/);
    expect(printingExportGuidance("orca3mf", false).description).toMatch(/Keeps all model colors/);
    expect(printingExportGuidance("orcaparts3mf", false).description).toMatch(/colored parts/);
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
