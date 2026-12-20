import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { ModelInfoTab } from "./ModelInfoTab";

describe("ModelInfoTab", () => {
  it("is an icon-only tab with an accessible name and no badge by default", () => {
    const html = renderToString(
      <ModelInfoTab selected={false} warningCount={0} tabIndex={-1} onSelect={() => {}} />,
    );
    expect(html).toContain('role="tab"');
    expect(html).toContain('aria-selected="false"');
    expect(html).toContain('aria-controls="model-info-panel"');
    expect(html).toContain('aria-label="Model info"');
    expect(html).not.toContain('data-testid="model-info-badge"');
    // Icon only: no visible text label inside the tab.
    expect(html).not.toContain(">Model info<");
  });

  it("shows a warning badge and announces warnings in the label", () => {
    const html = renderToString(
      <ModelInfoTab selected warningCount={3} tabIndex={0} onSelect={() => {}} />,
    );
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('data-testid="model-info-badge"');
    expect(html).toContain(">3<");
    expect(html).toContain('aria-label="Model info, 3 warnings"');
  });
});
