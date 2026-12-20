import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { MobileViewerInfo } from "./MobileViewerInfo";

const sections = (
  <>
    <div>Parts &amp; colors</div>
    <div>Print readiness</div>
    <div>OpenSCAD console</div>
  </>
);

describe("MobileViewerInfo", () => {
  it("hides the info sections behind the info button by default", () => {
    const html = renderToString(
      <MobileViewerInfo warningCount={0}>{sections}</MobileViewerInfo>,
    );
    expect(html).toContain('data-testid="viewer-info-button"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="Model information"');
    expect(html).not.toContain("Parts &amp; colors");
    expect(html).not.toContain("Print readiness");
    expect(html).not.toContain("OpenSCAD console");
    expect(html).not.toContain('data-testid="viewer-info-badge"');
  });

  it("shows a warning badge and announces warnings in the label", () => {
    const html = renderToString(
      <MobileViewerInfo warningCount={3}>{sections}</MobileViewerInfo>,
    );
    expect(html).toContain('data-testid="viewer-info-badge"');
    expect(html).toContain(">3<");
    expect(html).toContain('aria-label="Model information, 3 warnings"');
  });
});
