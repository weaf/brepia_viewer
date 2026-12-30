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
  warnings: [
    {
      id: "open-mesh",
      severity: "action",
      title: "The surface is not closed (10 open edges)",
      detail: "A printable model needs a watertight surface.",
    },
  ],
};

function text(html: string): string {
  return html.replace(/<!-- -->/g, "");
}

describe("PrintReadinessPanel", () => {
  it("leads with the conclusion in the summary, collapsed on mobile", () => {
    const html = renderToString(
      <PrintReadinessPanel readiness={readiness} defaultOpen={false} />,
    );
    // The verdict leads the summary, before size and colors.
    expect(text(html).indexOf("1 thing to check before printing")).toBeLessThan(
      text(html).indexOf("414.0 × 200.0 × 143.0 mm"),
    );
    expect(text(html)).toContain("one color");
    expect(text(html)).toContain("414.0 × 200.0 × 143.0 mm");
    expect(html).not.toContain('open=""');
  });

  it("shows model dimensions but no print-bed fit judgement", () => {
    const html = text(
      renderToString(<PrintReadinessPanel readiness={readiness} defaultOpen />),
    );
    expect(html).toContain("414.0 × 200.0 × 143.0 mm");
    expect(html).toContain("scale and");
    expect(html).toContain("placement are adjusted in your slicer");
    expect(html).not.toMatch(/print bed|Too large|Rotate to fit/i);
    expect(html).not.toContain('aria-label="Print bed size"');
  });

  it("explains action findings and demotes statistics with explanations", () => {
    const html = text(
      renderToString(<PrintReadinessPanel readiness={readiness} defaultOpen />),
    );
    expect(html).toContain("The surface is not closed (10 open edges)");
    expect(html).toContain("watertight surface");
    expect(html).toContain("Open mesh — not watertight");
    expect(html).toContain("2 separate pieces in the same file");
    expect(html).toContain("Unknown while the surface is open");
    expect(html).toContain("105,472");
    expect(html).toContain("larger file and");
  });

  it("says a closed model is good to export, with nothing to fix", () => {
    const html = text(
      renderToString(
        <PrintReadinessPanel
          readiness={{
            ...readiness,
            dimensionsMm: [100, 80, 40],
            closed: true,
            bodyCount: 1,
            volumeMm3: 320000,
            warnings: [],
          }}
          defaultOpen
        />,
      ),
    );
    expect(html).toContain("Ready to print ✓");
    expect(html).toContain("Ready to download:");
    expect(html).toContain("surface is closed");
    expect(html).toContain("Closed mesh — watertight");
    expect(html).toContain("rough hint of material use");
  });

  it("presents degenerate triangles as usually harmless, not a warning", () => {
    const html = text(
      renderToString(
        <PrintReadinessPanel
          readiness={{
            ...readiness,
            dimensionsMm: [223.9, 190, 84.53],
            closed: true,
            bodyCount: 10,
            volumeMm3: 345889.6,
            degenerateTriangleCount: 432,
            warnings: [
              {
                id: "degenerate-triangles",
                severity: "note",
                title: "432 degenerate triangles with no area",
                detail:
                  "Slicers normally ignore them, so this is usually harmless and needs no action.",
              },
            ],
          }}
          defaultOpen
        />,
      ),
    );
    expect(html).toContain("Ready to print ✓");
    expect(html).toContain("1 note");
    expect(html).toContain(
      "Usually harmless: 432 degenerate triangles with no area",
    );
    expect(html).toContain("needs no action");
    expect(html).not.toContain("1 warning");
  });

  it("is open by default on desktop", () => {
    const html = renderToString(
      <PrintReadinessPanel readiness={readiness} defaultOpen />,
    );
    expect(html).toContain('open=""');
  });
});
