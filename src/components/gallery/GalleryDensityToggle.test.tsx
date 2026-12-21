import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { GalleryDensityToggle } from "./GalleryDensityToggle";
import { DEFAULT_GALLERY_DENSITY } from "@/lib/galleryDensity";

describe("GalleryDensityToggle", () => {
  it("shows compact as the pressed standard and offers larger cards", () => {
    const html = renderToString(
      <GalleryDensityToggle density={DEFAULT_GALLERY_DENSITY} onChange={() => {}} />,
    );
    expect(html).toContain('aria-label="Switch to larger gallery cards"');
    expect(html).toContain('aria-pressed="true"');
  });

  it("offers the compact grid when roomier cards are active", () => {
    const html = renderToString(
      <GalleryDensityToggle density="comfortable" onChange={() => {}} />,
    );
    expect(html).toContain('aria-label="Switch to compact gallery grid"');
    expect(html).toContain('aria-pressed="false"');
  });
});
