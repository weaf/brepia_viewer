import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { ExperimentalMenu } from "./ExperimentalMenu";
import {
  OPENSCAD_DEFAULT_OUTPUT_LIMIT_MIB,
  OPENSCAD_OUTPUT_LIMIT_CHOICES,
} from "@/lib/openScadLimits";

function renderMenu(overrides: Partial<Parameters<typeof ExperimentalMenu>[0]> = {}) {
  return renderToString(
    <ExperimentalMenu
      fastPreviewEnabled={false}
      onFastPreviewChange={() => {}}
      sourceMoveEnabled={false}
      onSourceMoveChange={() => {}}
      outputLimitMiB={OPENSCAD_DEFAULT_OUTPUT_LIMIT_MIB}
      onOutputLimitChange={() => {}}
      {...overrides}
    />,
  );
}

describe("ExperimentalMenu active dot", () => {
  it("shows no active dot when no experimental tool is on", () => {
    const html = renderMenu();
    expect(html).toContain('aria-label="Experimental menu"');
    expect(html).not.toContain("An experimental tool is active");
  });

  it("shows the active dot for each remaining experimental tool", () => {
    expect(renderMenu({ fastPreviewEnabled: true })).toContain(
      "An experimental tool is active",
    );
    expect(renderMenu({ sourceMoveEnabled: true })).toContain(
      "An experimental tool is active",
    );
    const nonDefaultLimit = OPENSCAD_OUTPUT_LIMIT_CHOICES.find(
      (limit) => limit !== OPENSCAD_DEFAULT_OUTPUT_LIMIT_MIB,
    );
    expect(nonDefaultLimit).toBeDefined();
    expect(renderMenu({ outputLimitMiB: nonDefaultLimit })).toContain(
      "An experimental tool is active",
    );
  });

  it("hides the trigger label in the compact editor header but keeps its name", () => {
    const html = renderMenu({ compact: true });
    expect(html).toContain('aria-label="Experimental menu"');
    expect(html).toContain('class="hidden">Experimental</span>');
    // Outside the compact header the label is visible at every width,
    // including mobile gallery, not icon-only.
    expect(renderMenu()).toContain('class="text-[11px]">Experimental</span>');
  });
});

describe("ExperimentalMenu contents", () => {
  it("offers no theme choices; light/dark lives in the header toggle", () => {
    const html = renderMenu();
    expect(html).not.toContain("Theme:");
    expect(html).not.toContain("Ocean");
  });
});
