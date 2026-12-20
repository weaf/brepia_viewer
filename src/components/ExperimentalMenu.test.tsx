import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { ExperimentalMenu } from "./ExperimentalMenu";
import { DEFAULT_GUI_EXPERIMENTS, withGuiExperiment } from "@/lib/guiExperiments";
import { OPENSCAD_DEFAULT_OUTPUT_LIMIT_MIB } from "@/lib/openScadLimits";

function renderMenu(overrides: Partial<Parameters<typeof ExperimentalMenu>[0]> = {}) {
  return renderToString(
    <ExperimentalMenu
      fastPreviewEnabled={false}
      onFastPreviewChange={() => {}}
      sourceMoveEnabled={false}
      onSourceMoveChange={() => {}}
      outputLimitMiB={OPENSCAD_DEFAULT_OUTPUT_LIMIT_MIB}
      onOutputLimitChange={() => {}}
      guiExperiments={DEFAULT_GUI_EXPERIMENTS}
      onGuiExperimentChange={() => {}}
      {...overrides}
    />,
  );
}

describe("ExperimentalMenu GUI experiments", () => {
  it("shows no active dot when every experiment is off", () => {
    const html = renderMenu();
    expect(html).toContain('aria-label="Experimental menu"');
    expect(html).not.toContain("An experimental tool is active");
  });

  it("shows the active dot when a GUI experiment is enabled", () => {
    const html = renderMenu({
      guiExperiments: withGuiExperiment(DEFAULT_GUI_EXPERIMENTS, "parametersFirst", true),
    });
    expect(html).toContain("An experimental tool is active");
  });

  it("hides the trigger label in compact header mode but keeps its name", () => {
    const html = renderMenu({ compact: true });
    expect(html).toContain('aria-label="Experimental menu"');
    expect(html).toContain('class="hidden">Experimental</span>');
    expect(renderMenu()).toContain("sm:inline");
  });
});
