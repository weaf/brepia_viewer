import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { FilePathText } from "./FilePathText";

describe("FilePathText", () => {
  it("offers break points at slashes and before the extension, never break-all", () => {
    const html = renderToString(<FilePathText path="Baloon/baloon.scad" />);
    expect(html).toContain("/<wbr/>baloon<wbr/>.scad");
    expect(html).not.toContain("break-all");
    expect(html).toContain("break-words");
    expect(html).toContain("[word-break:normal]");
    expect(html).toContain('title="Baloon/baloon.scad"');
  });

  it("keeps a plain file name intact with a break before its extension", () => {
    const html = renderToString(<FilePathText path="snowflake.scad" />);
    expect(html).toContain("snowflake<wbr/>.scad");
  });
});
