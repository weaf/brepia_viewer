import { describe, expect, it } from "vitest";
import {
  thumbnailHue,
  thumbnailInitials,
  thumbnailStatusLabel,
} from "./galleryThumbnail";

describe("gallery thumbnail placeholder", () => {
  it("gives the same model the same hue every time", () => {
    expect(thumbnailHue("snowflake")).toBe(thumbnailHue("snowflake"));
    expect(thumbnailHue("snowflake")).toBeGreaterThanOrEqual(0);
    expect(thumbnailHue("snowflake")).toBeLessThan(360);
    expect(thumbnailHue("baloon")).not.toBe(thumbnailHue("snowflake"));
  });

  it("derives initials from the model name", () => {
    expect(thumbnailInitials("snowflake")).toBe("S");
    expect(thumbnailInitials("name-sign_v2.scad")).toBe("NS");
    expect(thumbnailInitials("låda v4")).toBe("LV");
    expect(thumbnailInitials("")).toBe("?");
  });

  it("labels each non-rendered state honestly", () => {
    expect(thumbnailStatusLabel("loading")).toMatch(/Rendering/);
    expect(thumbnailStatusLabel("failed")).toMatch(/unavailable/);
    expect(thumbnailStatusLabel(undefined)).toMatch(/visible/);
  });
});
