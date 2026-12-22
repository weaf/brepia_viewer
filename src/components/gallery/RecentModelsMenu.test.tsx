import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { RecentModelsMenu } from "./RecentModelsMenu";

describe("RecentModelsMenu", () => {
  it("is hidden when there are no recently opened models", () => {
    expect(renderToString(<RecentModelsMenu entries={[]} />)).toBe("");
  });

  it("shows one labelled 44px clock button with visible text instead of a chip row", () => {
    const html = renderToString(
      <RecentModelsMenu
        entries={[
          { key: "a", name: "key ring", open: () => {} },
          { key: "b", name: "cube", open: () => {} },
        ]}
      />,
    );
    expect(html).toContain('aria-label="Recently opened models"');
    expect(html).toContain("h-11");
    expect(html).toContain('>Recent</span>');
    // The list itself stays in the menu until the icon is tapped.
    expect(html).not.toContain("key ring");
    expect(html).not.toContain("Recently opened</");
  });
});
