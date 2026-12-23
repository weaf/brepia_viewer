import { describe, expect, it } from "vitest";
import {
  resolveViewerBackgroundLightness,
  themedViewerBackgroundColor,
} from "./viewerBackground";

describe("resolveViewerBackgroundLightness", () => {
  it.each([
    [null, 23],
    ["", 23],
    [" ", 23],
    ["n/a", 23],
    ["0", 0],
    ["100", 100],
    ["35", 35],
    ["-12", 0],
    ["140", 100],
  ])("resolves stored value %s", (stored, expected) => {
    expect(resolveViewerBackgroundLightness(stored, 23)).toBe(expected);
  });
});

describe("themedViewerBackgroundColor", () => {
  it("is exactly the established neutral gray without a tint", () => {
    // Default viewer background #3B3B3B is lightness 23.
    expect(themedViewerBackgroundColor(23, { hue: 0, saturation: 0 })).toBe(
      "#3b3b3b",
    );
    expect(themedViewerBackgroundColor(0, { hue: 210, saturation: 0 })).toBe(
      "#000000",
    );
    expect(
      themedViewerBackgroundColor(100, { hue: 210, saturation: 45 }),
    ).toBe("#ffffff");
  });

  it("tints the backdrop toward the theme hue at the slider lightness", () => {
    const ocean = themedViewerBackgroundColor(16, {
      hue: 210,
      saturation: 45,
    });
    const [red, green, blue] = [1, 3, 5].map((index) =>
      Number.parseInt(ocean.slice(index, index + 2), 16),
    );
    expect(blue).toBeGreaterThan(green);
    expect(green).toBeGreaterThan(red);
    // Same lightness, no tint: a different, neutral color.
    expect(ocean).not.toBe(
      themedViewerBackgroundColor(16, { hue: 0, saturation: 0 }),
    );
  });

  it("clamps out-of-range lightness", () => {
    expect(themedViewerBackgroundColor(-5, { hue: 0, saturation: 0 })).toBe(
      "#000000",
    );
    expect(themedViewerBackgroundColor(140, { hue: 0, saturation: 0 })).toBe(
      "#ffffff",
    );
  });
});
