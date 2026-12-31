import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { ModelThumbnail } from "./ModelThumbnail";

describe("ModelThumbnail", () => {
  it("shows the real preview image when one exists", () => {
    const html = renderToString(
      <ModelThumbnail name="snowflake" url="blob:preview" />,
    );
    expect(html).toContain('src="blob:preview"');
    expect(html).toContain('alt="Preview of snowflake"');
  });

  it("shows a labelled placeholder instead of a bare cube while rendering", () => {
    const html = renderToString(
      <ModelThumbnail name="snowflake" status="loading" />,
    );
    expect(html).toContain("Rendering preview…");
    expect(html).toContain('data-thumbnail-status="loading"');
    expect(html).not.toContain("<img");
  });

  it("shows repository photos as a carousel with controls", () => {
    const html = renderToString(
      <ModelThumbnail name="Box" images={["a.webp", "b.jpg"]} />,
    );
    expect(html).toContain('src="a.webp"');
    expect(html).toContain("Photo 1 of 2 of Box");
    expect(html).toContain('aria-label="Next photo of Box"');
    expect(html).toContain('aria-label="Previous photo of Box"');
  });

  it("shows the whole repository photo instead of cropping it", () => {
    const html = renderToString(
      <ModelThumbnail name="Snake" images={["tall.jpg", "wide.jpg"]} />,
    );
    // The photo itself is contained (whole model visible); only the
    // blurred backdrop copy behind it may cover the frame.
    expect(html).toMatch(/data-preview-photo[^>]*object-contain|object-contain[^>]*data-preview-photo/);
    expect(html).not.toMatch(/data-preview-photo[^>]*object-cover/);
  });

  it("says honestly when a preview could not be rendered", () => {
    const html = renderToString(
      <ModelThumbnail name="baloon" status="failed" />,
    );
    expect(html).toContain("Preview unavailable — open the model");
    expect(html).toContain('data-thumbnail-status="failed"');
  });
});
