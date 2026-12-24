import { describe, expect, it } from "vitest";
import { refreshEntrySource, refreshVariants } from "./refreshBuiltIn";
import type { OpenScadProject } from "@shared/openScadProject";
import { applyParameterSet } from "./openScadPresets";
import { applyLinkParameters } from "./applyLinkParameters";

function project(content: string): OpenScadProject {
  return { schemaVersion: 1, entrypointPath: "test.scad", files: [{ path: "test.scad", content }] };
}

const old = '/* [Character] */\ncharacter = "pacman"; // [pacman:Pac-Man,sonic:Sonic]\n\ndisplay_mode = "assembled"; // [assembled:Assembled,gallery:Gallery]\nsize = 30; // [1:100]\ncube(size);';
const next = old.replace("gallery:Gallery", "gallery:Gallery,print_plate:Print Plate")
  .replace("size = 30", "size = 40").replace("cube(size)", "sphere(size)");

describe("refreshing built-in working copies", () => {
  it("uses the new source for an unchanged model", () => {
    expect(refreshEntrySource(project(old), old, project(next))).toBe(next);
  });
  it("keeps a shared character choice but adopts new controls, geometry and defaults", () => {
    const edited = applyLinkParameters(old, { character: "sonic" }).code;
    expect(edited).not.toEqual(old);
    expect(refreshEntrySource(project(old), edited, project(next)))
      .toBe(next.replace('"pacman"', '"sonic"'));
  });
  it("replays Customizer presets", () => {
    const edited = applyParameterSet(project(old), { display_mode: "gallery" }).project.files[0].content;
    expect(refreshEntrySource(project(old), edited, project(next)))
      .toBe(next.replace('"assembled"', '"gallery"'));
  });
  it("retains handwritten code and incompatible edits", () => {
    for (const edit of [old + "\n// work", old.replace("cube", "cylinder")]) {
      expect(refreshEntrySource(project(old), edit, project(next))).toBe(edit);
    }
    const local = old.replace("size = 30", "size = 20");
    expect(refreshEntrySource(project(old), local, project(next.replaceAll("size", "width")))).toBe(local);
  });
  it("updates upstream presets independently of user changes", () => {
    const base = { originalParameters: {}, activeName: null, parameterSets: {
      Default: {size:"1"}, Custom: {size:"2"},
    }};
    const local = { ...base, activeName: "Custom", parameterSets: {
      ...base.parameterSets, Custom: {size:"3"}, Mine: {size:"5"},
    }};
    const incoming = { ...base, parameterSets: { Default: {size:"6"}, Custom: {size:"7"} } };
    expect(refreshVariants(base, local, incoming)).toEqual({
      ...local, parameterSets: { ...local.parameterSets, Default: {size:"6"} },
    });
    expect(refreshVariants(undefined, local, incoming)).toEqual(local);
  });
});
