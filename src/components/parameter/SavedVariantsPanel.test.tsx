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
  it("shows a visible text label on every preset action at every width", () => {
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
    // 3x2 grid below desktop so labels fit, wrapping row on desktop.
    expect(html).toContain('data-testid="saved-variants-actions"');
    expect(html).toContain("grid-cols-3");
    expect(html).toContain("lg:flex-wrap");
    // Visible short labels (not icon-only, not hidden until lg); only the
    // longer suffixes ("variant", "JSON") are desktop-only.
    for (const text of ["Update", "Rename", "Delete", "Save new", "Import", "Export", "Original"]) {
      expect(html).toContain(`>${text}<`);
    }
    expect(html).not.toContain('class="hidden lg:inline">Update');
    // A selected variant disables nothing, so no hint is shown.
    expect(html).not.toContain('data-testid="saved-variants-disabled-hint"');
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
    // The reason is visible text, not only a hover tooltip, and the
    // disabled actions point at it.
    expect(html).toContain('data-testid="saved-variants-disabled-hint"');
    expect(html).toContain("Choose a saved variant to update, rename or delete it.");
    expect(html).toContain('aria-describedby="saved-variants-disabled-hint"');
  });

  it("explains in text why export is disabled when no variant exists", () => {
    const html = renderToString(
      <SavedVariantsPanel
        saved={{ originalParameters: {}, parameterSets: {}, activeName: null }}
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
    expect(html).toMatch(/disabled=""[^>]*aria-label="Export preset JSON"/);
    expect(html).toContain("Save or import a variant before exporting.");
  });
});
