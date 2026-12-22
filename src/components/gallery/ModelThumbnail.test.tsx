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

  it("says honestly when a preview could not be rendered", () => {
    const html = renderToString(
      <ModelThumbnail name="baloon" status="failed" />,
    );
    expect(html).toContain("Preview unavailable — open the model");
    expect(html).toContain('data-thumbnail-status="failed"');
  });
});
