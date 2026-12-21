import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { SavedVariantsPanel } from "./SavedVariantsPanel";

const noop = () => {};

function render(selected: string | null) {
  return renderToString(
    <SavedVariantsPanel
      saved={{
        originalParameters: { width: "10" },
        parameterSets: { Large: { width: "20" } },
        activeName: selected,
      }}
      onCreate={noop}
      onApply={noop}
      onUpdate={noop}
      onRename={noop}
      onDelete={noop}
      onReset={noop}
      onImport={noop}
      onExport={noop}
    />,
  );
}

describe("SavedVariantsPanel", () => {
  it("keeps every preset action as a labelled 44px icon button for the mobile row", () => {
    const html = render("Large");
    for (const label of [
      "Restore original parameters",
      "Update selected variant",
      "Rename selected variant",
      "Delete selected variant",
      "Save new variant",
      "Import preset JSON",
      "Export preset JSON",
    ]) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    // One non-wrapping action row below desktop, wrapping with text on desktop.
    expect(html).toContain('data-testid="saved-variants-actions"');
    expect(html).toContain("flex-nowrap");
    expect(html).toContain("lg:flex-wrap");
    // Icon-only below desktop: 44px targets, labels hidden until lg.
    expect(html).toContain("h-11 w-11");
    expect(html).toContain("hidden lg:inline");
    // No function removed: select, name input and file input remain.
    expect(html).toContain('aria-label="Choose saved variant"');
    expect(html).toContain('aria-label="Name for new variant"');
    expect(html).toContain('aria-label="OpenSCAD preset JSON file"');
  });

  it("disables selection actions when no variant is selected", () => {
    const html = render(null);
    expect(html).toMatch(/disabled=""[^>]*aria-label="Update selected variant"/);
    expect(html).toMatch(/disabled=""[^>]*aria-label="Rename selected variant"/);
    expect(html).toMatch(/disabled=""[^>]*aria-label="Delete selected variant"/);
    // Saving a new variant and importing stay available.
    expect(html).not.toMatch(/disabled=""[^>]*aria-label="Save new variant"/);
    expect(html).not.toMatch(/disabled=""[^>]*aria-label="Import preset JSON"/);
  });
});
