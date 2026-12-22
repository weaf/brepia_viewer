import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { ShareLinkPanel } from "./ShareLinkPanel";

describe("ShareLinkPanel", () => {
  it("shows the copyable link and states that gradient settings are excluded", () => {
    const url =
      "https://viewer.notydesign.se/?library=parametric-designs&file=Baloon%2Fbaloon.scad&params=eyJ3aWR0aCI6MTB9";
    const html = renderToString(<ShareLinkPanel url={url} onClose={() => {}} />);
    expect(html).toContain('aria-label="Share link"');
    expect(html).toContain("readOnly");
    // The URL is visible in the input, not only in a toast.
    expect(html).toContain("library=parametric-designs");
    expect(html).toContain("Copy link");
    expect(html).toContain('aria-label="Close share link panel"');
    expect(html).toContain("current parameter values");
    expect(html).toContain("Gradient settings are not included in the link.");
    // Opening the panel must not claim the link was already copied.
    expect(html).toContain("Copy this link to share the model.");
    expect(html).not.toContain("Link copied");
  });
});
