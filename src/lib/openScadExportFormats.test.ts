import { describe, expect, it } from "vitest";
import {
  OPENSCAD_EXPORT_FORMATS,
  PRINTING_EXPORT_FORMAT_IDS,
  otherExportFormats,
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
