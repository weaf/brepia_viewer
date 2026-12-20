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
    expect(html.replace(/<!-- -->/g, "")).toContain("1 warning");
    expect(html).not.toContain('open=""');
  });

  it("is open by default on desktop", () => {
    const html = renderToString(
      <PrintReadinessPanel readiness={readiness} defaultOpen />,
    );
    expect(html).toContain('open=""');
    expect(html).toContain("Open mesh");
  });
});
