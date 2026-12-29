import { describe, expect, it } from "vitest";
import parseParameters from "@shared/parseParameters";
import { paletteSlots, pickedColor, shownColor } from "./paletteSlots";

const code = 'character = "cat";\nmanual = false;\nbutton = "#EE9120";\nshell = "#FFCC05";\n' +
  '/* [Hidden] */\n// @brepia-palette character manual button shell\n' +
  'palette = [\n ["pacman", ["#EE9120","#FFCC05"]],\n ["cat", ["#F6E6CE","#E89547"]]\n];';
function read(source: string) {
  return paletteSlots(source, parseParameters(source));
}

describe("SCAD palette display", () => {
  it("projects only automatic swatches and keeps source values for reset and history", () => {
    const raw = parseParameters(code);
    const slots = paletteSlots(code, raw);
    expect(shownColor(slots.get("button"), "#EE9120")).toBe("#F6E6CE");
    expect(shownColor(slots.get("button"), "#00FF00")).toBe("#00FF00");
    expect(shownColor(slots.get("shell"), "#FFCC05")).toBe("#E89547");
    expect(raw.find(p => p.name === "button")?.value).toBe("#EE9120");
    expect(read(code.replace("cat", "pacman")).get("button")?.selected).toBe("#EE9120");
    expect(read(code.replace("false", "true")).size).toBe(0);
  });

  it("supports an explicit pick of the automatic RGB on a different character", () => {
    const slot = read(code).get("button");
    expect(pickedColor(slot, "#EE9120")).toBe("#EE9120FF");
    expect(pickedColor(slot, "#00FF00")).toBe("#00FF00");
    expect(shownColor(slot, "#EE9120FF")).toBe("#EE9120FF");
    expect(pickedColor(undefined, "#EE9120")).toBe("#EE9120");
  });

  it("ignores unmarked tables, missing selectors, unknown keys and malformed rows", () => {
    for (const s of [code.replace("@brepia", "other"), code.replace("cat", "missing"),
      code.replace("character manual", "absent manual"), code.replace('"#E89547"', "fn()"),
      code.replace(',"#E89547"', ""), code.replace("#F6E6CE", "red")]) {
      expect(read(s).size).toBe(0);
    }
    expect(read(code.replaceAll("\n", "\r\n")).size).toBe(2);
  });
});
