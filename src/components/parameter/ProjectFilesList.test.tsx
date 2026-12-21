import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { ProjectFilesList } from "./ProjectFilesList";
import { projectFileBasename } from "@/lib/projectFileName";

describe("projectFileBasename", () => {
  it("shows only the model name, not the folder path", () => {
    expect(projectFileBasename("Chain_ring/key_ring.scad")).toBe("key_ring.scad");
    expect(projectFileBasename("model.scad")).toBe("model.scad");
    expect(projectFileBasename("a/b/c/part.scad")).toBe("part.scad");
  });
});

describe("ProjectFilesList", () => {
  it("renders one compact row with just the file name and an edit icon", () => {
    const html = renderToString(
      <ProjectFilesList
        files={[{ path: "Chain_ring/key_ring.scad" }]}
        onOpenFile={() => {}}
      />,
    );
    expect(html).toContain(">key_ring.scad</span>");
    // The folder path is not visible text; it only labels the edit action.
    expect(html).not.toContain(">Chain_ring/key_ring.scad</span>");
    expect(html).toContain('aria-label="Edit Chain_ring/key_ring.scad"');
    expect(html).toContain("h-11 w-11");
    expect(html).not.toContain(">Open</button>");
    expect(html.match(/data-testid="project-file-row"/g)).toHaveLength(1);
  });

  it("renders a compact row per file when there are several", () => {
    const html = renderToString(
      <ProjectFilesList
        files={[
          { path: "Chain_ring/key_ring.scad" },
          { path: "lib/chain.scad" },
          { path: "other/chain.scad" },
        ]}
        assetCount={2}
        onOpenFile={() => {}}
      />,
    );
    expect(html.match(/data-testid="project-file-row"/g)).toHaveLength(3);
    expect(html).toContain(">key_ring.scad</span>");
    expect(html.match(/>chain\.scad<\/span>/g)).toHaveLength(2);
    // Same basename in different folders stays distinguishable by label.
    expect(html).toContain('aria-label="Edit lib/chain.scad"');
    expect(html).toContain('aria-label="Edit other/chain.scad"');
  });
});
