import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { PrintReadinessPanel } from "./PrintReadinessPanel";
import type { PrintReadiness } from "@/lib/printReadiness";

const readiness: PrintReadiness = {
  dimensionsMm: [414, 200, 143],
  triangleCount: 105472,
  volumeMm3: null,
  closed: false,
  bodyCount: 2,
  openEdgeCount: 10,
  nonManifoldEdgeCount: 0,
  degenerateTriangleCount: 0,
  inconsistentWinding: false,
  warnings: ["Open mesh"],
};

describe("PrintReadinessPanel", () => {
  it("is collapsed by default on mobile with key figures in the summary", () => {
    const html = renderToString(
      <PrintReadinessPanel readiness={readiness} defaultOpen={false} />,
    );
    expect(html).toContain("Print readiness");
    expect(html.replace(/<!-- -->/g, "")).toContain("414.0 × 200.0 × 143.0 mm");
    // 1 mesh warning + 1 bed warning: 414 mm does not fit a 256 mm bed.
    expect(html.replace(/<!-- -->/g, "")).toContain("2 warnings");
    expect(html).toContain("Too large for bed");
    expect(html).not.toContain('open=""');
  });

  it("warns with the oversize axis and offers bed sizes", () => {
    const html = renderToString(
      <PrintReadinessPanel readiness={readiness} defaultOpen />,
    );
    expect(html.replace(/<!-- -->/g, "")).toContain(
      "Too large for the 256 × 256 × 256 mm print bed: X 414 mm exceeds 256 mm",
    );
    expect(html).toContain('aria-label="Print bed size"');
    expect(html).toContain("350 × 350 × 350 mm");
  });

  it("says a fitting model fits, with no bed warning", () => {
    const html = renderToString(
      <PrintReadinessPanel
        readiness={{ ...readiness, dimensionsMm: [100, 80, 40], warnings: [] }}
        defaultOpen
      />,
    );
    expect(html).toContain("Fits the 256 × 256 × 256 mm print bed.");
    expect(html).not.toContain("Too large for bed");
    expect(html.replace(/<!-- -->/g, "")).not.toContain("warning");
  });

  it("is open by default on desktop", () => {
    const html = renderToString(
      <PrintReadinessPanel readiness={readiness} defaultOpen />,
    );
    expect(html).toContain('open=""');
    expect(html).toContain("Open mesh");
  });
});
