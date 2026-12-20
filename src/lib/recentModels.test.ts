import { describe, expect, it } from "vitest";
import { addRecentModel, parseRecentModels, type RecentModelEntry } from "./recentModels";

const upload = (id: string): RecentModelEntry => ({ kind: "upload", id, name: id });
const builtIn = (path: string): RecentModelEntry => ({
  kind: "built-in", repositoryId: "parametric-designs", path, name: path,
});

describe("addRecentModel", () => {
  it("puts the newest first and deduplicates", () => {
    const entries = addRecentModel([upload("a"), builtIn("x.scad")], upload("a"));
    expect(entries.map((e) => e.name)).toEqual(["a", "x.scad"]);
    expect(addRecentModel(entries, builtIn("y.scad")).map((e) => e.name))
      .toEqual(["y.scad", "a", "x.scad"]);
  });

  it("caps the list", () => {
    let entries: RecentModelEntry[] = [];
    for (let i = 0; i < 12; i += 1) entries = addRecentModel(entries, upload(`m${i}`));
    expect(entries).toHaveLength(8);
    expect(entries[0].name).toBe("m11");
  });
});

describe("parseRecentModels", () => {
  it("tolerates missing, corrupt and malformed data", () => {
    expect(parseRecentModels(null)).toEqual([]);
    expect(parseRecentModels("not json")).toEqual([]);
    expect(parseRecentModels('{"kind":"upload"}')).toEqual([]);
    expect(parseRecentModels(JSON.stringify([
      upload("a"), { kind: "upload" }, null, upload("a"), builtIn("x.scad"),
    ])).map((e) => e.name)).toEqual(["a", "x.scad"]);
  });
});
