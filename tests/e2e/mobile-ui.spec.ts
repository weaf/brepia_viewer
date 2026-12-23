import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const cubeScad = [
  "// Width",
  "width = 10; // [5:1:50]",
  'echo("hello from cube");',
  "cube([width, 10, 10]);",
  "",
].join("\n");

test("mobile gallery is compact with secondary actions in the More menu", async ({ page, browserName }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload model", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "More gallery actions" })).toBeVisible();
  // Secondary actions and intro text do not take screen space up front.
  await expect(page.getByRole("button", { name: "Clear local data" })).toHaveCount(0);
  await expect(page.getByText("View and edit OpenSCAD models directly")).toBeHidden();
  await expect(page.getByLabel("Search models")).toBeVisible();
  // Experimental carries a visible text label on mobile, not just an icon.
  const experimentalButton = page.getByRole("button", { name: "Experimental menu" });
  await expect(experimentalButton).toBeVisible();
  await expect(experimentalButton.locator("span", { hasText: "Experimental" })).toBeVisible();

  // Firefox mobile emulation does not open the Radix menu on tap;
  // Chromium covers the menu contents.
  test.skip(browserName === "firefox", "Radix menu tap unsupported in Firefox mobile emulation");
  await page.getByRole("button", { name: "More gallery actions" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Upload folder/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Import from URL/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Clear local data/ })).toBeVisible();
  // Same red Danger zone heading as in the editor More menu.
  await expect(page.getByText("Danger zone")).toBeVisible();

  // Import panel: Escape closes it and focus returns to More; the Cancel
  // button closes it too.
  await page.getByRole("menuitem", { name: /Import from URL/ }).click();
  await expect(page.getByLabel("OpenSCAD file or GitHub project URL")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel import" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("OpenSCAD file or GitHub project URL")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "More gallery actions" })).toBeFocused();
  await page.getByRole("button", { name: "More gallery actions" }).click();
  await page.getByRole("menuitem", { name: /Import from URL/ }).click();
  await expect(page.getByLabel("OpenSCAD file or GitHub project URL")).toBeVisible();
  await page.getByRole("button", { name: "Cancel import" }).click();
  await expect(page.getByLabel("OpenSCAD file or GitHub project URL")).toHaveCount(0);
});

test("mobile viewer hides info sections behind the info tab", async ({ page, browserName }) => {
  // A long model name must stay on one ellipsised header line instead of
  // wrapping letter by letter next to Export/Save.
  // WebKit does not support isMobile emulation for the upload flow here;
  // Chromium and Firefox cover the mobile viewer behavior.
  test.skip(browserName === "webkit", "isMobile emulation unsupported in WebKit");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();
  await page
    .locator('input[type="file"][accept=".scad,.scad.txt"]')
    .setInputFiles({
      name: "a-very-long-model-name-for-the-mobile-header.scad",
      mimeType: "text/plain",
      buffer: Buffer.from(cubeScad),
    });
  await expect(page.getByTestId("model-workspace")).toBeVisible();

  // One short header row. Export and Save keep visible text on mobile
  // (their icons yield instead) and the model name keeps a usable
  // one-line ellipsised column.
  const header = page.getByTestId("model-editor-header");
  await expect(header).toBeVisible();
  const headerBox = await header.boundingBox();
  expect(headerBox).not.toBeNull();
  expect(headerBox!.height).toBeLessThan(70);
  const exportButton = page.getByRole("button", { name: "Export model" });
  const saveButton = page.getByRole("button", { name: "Save locally", exact: true });
  await expect(exportButton).toBeVisible();
  await expect(exportButton.locator("span")).toBeVisible();
  const modelName = page.getByTestId("model-editor-name");
  await expect(modelName).toHaveText("a-very-long-model-name-for-the-mobile-header");
  const nameBox = await modelName.boundingBox();
  expect(nameBox).not.toBeNull();
  expect(nameBox!.height).toBeLessThan(24);
  // Narrower mobile icon buttons/padding give the name a usable
  // column (it used to truncate to a few characters, e.g. "Big…").
  expect(nameBox!.width).toBeGreaterThan(72);
  const nameStyle = await modelName.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      whiteSpace: style.whiteSpace,
      textOverflow: style.textOverflow,
      ellipsised: element.scrollWidth > element.clientWidth,
    };
  });
  expect(nameStyle).toEqual({
    whiteSpace: "nowrap",
    textOverflow: "ellipsis",
    ellipsised: true,
  });
  await expect(saveButton).toBeVisible();
  await expect(saveButton).toContainText("Save locally");
  // Clear local data is not a header icon next to Save any more; it lives
  // in the More menu's danger zone.
  await expect(header.getByRole("button", { name: "Clear local data" })).toHaveCount(0);
  const moreButton = page.getByRole("button", { name: "More editor actions" });
  await expect(moreButton).toBeVisible();
  for (const button of [exportButton, saveButton, moreButton]) {
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }

  const infoTab = page.getByRole("tab", { name: /Model info/ });
  await expect(infoTab).toBeVisible({ timeout: 60_000 });
  // Icon-only tab next to Gradient; sections are not visible before selecting it.
  await expect(infoTab).toHaveText("");
  // The tab is called Customize (not Source) and fits on one row with
  // Gradient and the info icon without wrapping.
  const customizeTab = page.getByRole("tab", { name: "Customize" });
  const gradientTab = page.getByRole("tab", { name: "Gradient" });
  await expect(customizeTab).toBeVisible();
  await expect(page.getByRole("tab", { name: /Source/ })).toHaveCount(0);
  const tabBoxes = await Promise.all(
    [customizeTab, gradientTab, infoTab].map((tab) => tab.boundingBox()),
  );
  for (const box of tabBoxes) expect(box).not.toBeNull();
  const tabTop = tabBoxes[0]!.y;
  for (const box of tabBoxes) {
    expect(Math.abs(box!.y - tabTop)).toBeLessThan(4);
    expect(box!.height).toBeLessThan(52);
  }
  await expect(page.getByTestId("viewer-info-button")).toHaveCount(0);
  await expect(page.getByTestId("print-readiness")).toBeHidden();

  await infoTab.click();
  await expect(infoTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("print-readiness")).toContainText(
    "10.00 × 10.00 × 10.00 mm",
    { timeout: 60_000 },
  );
  await expect(page.getByTestId("openscad-console")).toContainText("hello from cube");

  await page.getByRole("tab", { name: "Customize" }).click();
  await expect(page.getByTestId("print-readiness")).toBeHidden();
});

test("gallery density defaults to compact, toggles by icon and persists", async ({ page }) => {
  // Stored choices from the removed GUI experiments must not break or
  // override the new standard layout.
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "brepia-gui-experiments",
      JSON.stringify({
        parametersFirst: true,
        viewerFirst: true,
        compactGallery: false,
        compactHeader: true,
      }),
    );
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();

  const toLarger = page.getByRole("button", { name: "Switch to larger gallery cards" });
  await expect(toLarger).toBeVisible();
  await expect(toLarger).toHaveAttribute("aria-pressed", "true");
  // Legacy experiment choices were cleaned up on load.
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem("brepia-gui-experiments")))
    .toBeNull();

  await toLarger.click();
  const toCompact = page.getByRole("button", { name: "Switch to compact gallery grid" });
  await expect(toCompact).toBeVisible();
  await expect(toCompact).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem("brepia-gallery-density")))
    .toBe("comfortable");

  // The choice survives a reload on this device.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Switch to compact gallery grid" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Switch to compact gallery grid" }).click();
  await expect(
    page.getByRole("button", { name: "Switch to larger gallery cards" }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("mobile editor presets, history preview, project row and recent menu", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Radix menu tap and isMobile emulation are covered in Chromium");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();
  // No recents yet: the clock icon is hidden and no chip row takes space.
  await expect(page.getByRole("button", { name: "Recently opened models" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Recently opened" })).toHaveCount(0);

  await page
    .locator('input[type="file"][accept=".scad,.scad.txt"]')
    .setInputFiles({
      name: "cube.scad",
      mimeType: "text/plain",
      buffer: Buffer.from(cubeScad),
    });
  await expect(page.getByTestId("model-workspace")).toBeVisible();

  // 5.3: one compact project row, file name only, edit icon.
  await expect(page.getByTestId("project-file-row")).toHaveCount(1);
  await expect(page.getByTestId("project-file-row")).toContainText("cube.scad");
  await expect(page.getByRole("button", { name: "Edit cube.scad" })).toBeVisible();

  // 5.1 + 5.1.1: presets closed by default; Presets/History/Scroll are
  // 44px icons on the same row as the tabs.
  await expect(page.getByTestId("saved-variants-panel")).toHaveCount(0);
  const presetsButton = page.getByRole("button", { name: "Show saved variants" });
  const historyButton = page.getByRole("button", { name: "Show version history" });
  const scrollButton = page.getByRole("button", { name: /viewer and parameters layout/ });
  for (const button of [presetsButton, historyButton, scrollButton]) {
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await expect(button.locator("span")).toBeHidden();
  }
  const presetsBox = await presetsButton.boundingBox();
  const historyBox = await historyButton.boundingBox();
  const scrollBox = await scrollButton.boundingBox();
  expect(Math.abs(presetsBox!.y - historyBox!.y)).toBeLessThan(2);
  expect(Math.abs(presetsBox!.y - scrollBox!.y)).toBeLessThan(2);

  // Opening presets shows all actions as one icon row.
  await presetsButton.click();
  await expect(page.getByTestId("saved-variants-panel")).toBeVisible();
  const actions = page.getByTestId("saved-variants-actions");
  for (const name of [
    "Update selected variant",
    "Rename selected variant",
    "Delete selected variant",
    "Save new variant",
    "Import preset JSON",
    "Export preset JSON",
  ]) {
    const action = actions.getByRole("button", { name });
    await expect(action).toBeVisible();
    const box = await action.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  await page.getByRole("button", { name: "Hide saved variants" }).click();
  await expect(page.getByTestId("saved-variants-panel")).toHaveCount(0);

  // History: change width so there are two versions, then the eye renders
  // the older version in the model view with its parameter values shown
  // read-only; cancel returns to the current values without saving.
  const widthInput = page.getByLabel("Width", { exact: true });
  await widthInput.fill("20");
  await widthInput.press("Enter");
  await expect(widthInput).toHaveValue("20");
  await historyButton.click();
  await expect(page.getByTestId("version-history-panel")).toBeVisible();
  await page.getByRole("button", { name: /Preview version from/ }).last().click();
  const preview = page.getByTestId("version-history-preview");
  await expect(preview).toBeVisible();
  await expect(preview).toContainText("width");
  await expect(preview).toContainText("= 10");
  const banner = page.getByTestId("history-preview-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Previewing version from");
  await expect(widthInput).toHaveValue("10");
  await expect(widthInput).toBeDisabled();
  await banner.getByRole("button", { name: "Cancel preview" }).click();
  await expect(page.getByTestId("version-history-preview")).toHaveCount(0);
  await expect(banner).toHaveCount(0);
  await expect(widthInput).toHaveValue("20");
  await expect(widthInput).toBeEnabled();

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: /Delete version from/ }).first().click();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: /Delete version from/ }).first().click();
  await expect(page.getByTestId("version-history-panel")).toContainText("No versions yet");

  // 5.4: back in the gallery, recents live behind the clock icon by More;
  // searching hides the icon again.
  await page.getByRole("button", { name: "Back to model gallery" }).click();
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recently opened" })).toHaveCount(0);
  const recentButton = page.getByRole("button", { name: "Recently opened models" });
  await expect(recentButton).toBeVisible();
  // Visible text label next to the clock icon, also on mobile.
  await expect(recentButton).toContainText("Recent");
  await page.getByLabel("Search models").fill("no-such-model");
  await expect(page.getByRole("button", { name: "Recently opened models" })).toHaveCount(0);
  await page.getByLabel("Search models").fill("");
  await expect(recentButton).toBeVisible();
  await recentButton.click();
  await expect(page.getByRole("menuitem", { name: "Open recent model cube" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Open recent model cube" }).click();
  await expect(page.getByTestId("model-workspace")).toBeVisible();
  // Reopening also starts with presets closed on mobile.
  await expect(page.getByTestId("saved-variants-panel")).toHaveCount(0);
});

test("mobile editor More menu holds Clear local data in a danger zone", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Radix menu tap is covered in Chromium");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();
  await page
    .locator('input[type="file"][accept=".scad,.scad.txt"]')
    .setInputFiles({
      name: "cube.scad",
      mimeType: "text/plain",
      buffer: Buffer.from(cubeScad),
    });
  await expect(page.getByTestId("model-workspace")).toBeVisible();

  await page.getByRole("button", { name: "More editor actions" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.getByText("Danger zone")).toBeVisible();
  const clearItem = page.getByRole("menuitem", { name: /Clear local data/ });
  await expect(clearItem).toBeVisible();
  const clearBox = await clearItem.boundingBox();
  expect(clearBox!.height).toBeGreaterThanOrEqual(44);

  // Choosing it still asks for confirmation; dismissing keeps everything.
  page.once("dialog", (dialog) => void dialog.dismiss());
  await clearItem.click();
  await expect(page.getByTestId("model-workspace")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save locally", exact: true })).toBeVisible();
});

test("mobile export menu leads with the recommended choice and color consequences", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Radix menu tap is covered in Chromium");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();
  await page
    .locator('input[type="file"][accept=".scad,.scad.txt"]')
    .setInputFiles({
      name: "cube.scad",
      mimeType: "text/plain",
      buffer: Buffer.from(cubeScad),
    });
  await expect(page.getByTestId("model-workspace")).toBeVisible();
  await expect(page.getByRole("button", { name: "Export model" })).toBeEnabled({
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "Export model" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.getByText("For printing", { exact: true })).toBeVisible();

  // Recommended generic .3MF first with standard color data; STL loses colors.
  const items = page.getByRole("menuitem");
  await expect(items.first()).toContainText(".3MF");
  await expect(items.first()).toContainText("Recommended");
  await expect(items.first()).toContainText("standard color data");
  await expect(page.getByRole("menuitem", { name: /\.STL/ })).toContainText(
    "colors are lost",
  );
  await expect(
    page.getByRole("menuitem", { name: "Orca Color: Single Object" }),
  ).toContainText("model colors as filament painting");

  // Grouping kept: other formats stay collapsed until expanded.
  await expect(page.getByRole("menuitem", { name: /\.SCAD/ })).toHaveCount(0);
  await page.getByRole("menuitem", { name: /Other formats/ }).click();
  const scadItem = page.getByRole("menuitem", { name: /\.SCAD/ });
  await expect(scadItem).toBeVisible();
  // Other-format descriptions wrap instead of truncating to one line.
  await expect(scadItem).toContainText("Source code — re-open and edit later");
  const descriptionStyle = await scadItem
    .locator("span", { hasText: "Source code" })
    .evaluate((element) => getComputedStyle(element).whiteSpace);
  expect(descriptionStyle).toBe("normal");
  await page.keyboard.press("Escape");
});

test("sticky viewer and dimension handle experiments are opt-in and persist", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Radix menu tap is covered in Chromium");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();
  await page
    .locator('input[type="file"][accept=".scad,.scad.txt"]')
    .setInputFiles({
      name: "cube.scad",
      mimeType: "text/plain",
      buffer: Buffer.from(cubeScad),
    });
  const workspace = page.getByTestId("model-workspace");
  await expect(workspace).toBeVisible();
  // Both experiments off by default: layout and viewer exactly as before.
  await expect(workspace).toHaveAttribute("data-sticky-viewer", "false");
  await expect(workspace).toHaveAttribute("data-layout-locked", "false");
  await expect(page.getByTestId("dimension-handle-x")).toHaveCount(0);

  await page.getByRole("button", { name: "Experimental menu" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page
    .getByRole("menuitemcheckbox", { name: "Enable sticky 3D view on mobile" })
    .click();
  // The menu closes on toggle; reopen for the second experiment.
  await page.getByRole("button", { name: "Experimental menu" }).click();
  await page
    .getByRole("menuitemcheckbox", {
      name: "Enable direct manipulation dimension handles",
    })
    .click();
  await page.keyboard.press("Escape");

  // Sticky layout pins the viewer; the width handle appears on the model.
  await expect(workspace).toHaveAttribute("data-sticky-viewer", "true");
  await expect(workspace).toHaveAttribute("data-layout-locked", "true");
  await expect(page.getByTestId("dimension-handle-x")).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByTestId("dimension-handle-x")).toContainText("Width");
  // The handle label is offset inward and must not cover the
  // dimension strip, view presets, or toolbar on mobile.
  const handleLabel = page.getByTestId("dimension-handle-x");
  for (const control of [
    page.getByTestId("model-dimension-strip"),
    page.getByRole("group", { name: "Model view" }),
    page.getByTestId("viewer-fit-toolbar-button"),
    page.getByRole("button", { name: "Orthographic view" }),
  ]) {
    const [labelBox, controlBox] = await Promise.all([
      handleLabel.boundingBox(),
      control.boundingBox(),
    ]);
    expect(labelBox).not.toBeNull();
    expect(controlBox).not.toBeNull();
    const intersects =
      labelBox!.x < controlBox!.x + controlBox!.width &&
      labelBox!.x + labelBox!.width > controlBox!.x &&
      labelBox!.y < controlBox!.y + controlBox!.height &&
      labelBox!.y + labelBox!.height > controlBox!.y;
    expect(intersects).toBe(false);
  }

  // Choices persist per device across a reload.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();
  await page.getByRole("button", { name: "Experimental menu" }).click();
  await expect(
    page.getByRole("menuitemcheckbox", {
      name: "Enable sticky 3D view on mobile",
    }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(
    page.getByRole("menuitemcheckbox", {
      name: "Enable direct manipulation dimension handles",
    }),
  ).toHaveAttribute("aria-checked", "true");
});

test("no-drag-handles notice never overlaps viewer controls and dismisses per model", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Radix menu tap is covered in Chromium");
  const overlaps = async (
    a: ReturnType<typeof page.getByTestId>,
    b: ReturnType<typeof page.getByTestId>,
  ) => {
    const [boxA, boxB] = await Promise.all([a.boundingBox(), b.boundingBox()]);
    expect(boxA).not.toBeNull();
    expect(boxB).not.toBeNull();
    return (
      boxA!.x < boxB!.x + boxB!.width &&
      boxA!.x + boxA!.width > boxB!.x &&
      boxA!.y < boxB!.y + boxB!.height &&
      boxA!.y + boxA!.height > boxB!.y
    );
  };

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();
  // A parameter that is not a safely identifiable main dimension:
  // no drag handles, so the notice appears.
  await page
    .locator('input[type="file"][accept=".scad,.scad.txt"]')
    .setInputFiles({
      name: "plain-cube.scad",
      mimeType: "text/plain",
      buffer: Buffer.from(
        ["// Size", "size = 10; // [5:1:50]", "cube(size);", ""].join("\n"),
      ),
    });
  const workspace = page.getByTestId("model-workspace");
  await expect(workspace).toBeVisible();
  const strip = page.getByTestId("model-dimension-strip");
  await expect(strip).toBeVisible({ timeout: 60_000 });
  const viewPresets = page.getByRole("group", { name: "Model view" });
  const fitButton = page.getByTestId("viewer-fit-toolbar-button");
  const orthoButton = page.getByRole("button", { name: "Orthographic view" });

  // Orientation cube visible by default; projection is the restored
  // square/cube icons (accessible names, no Ortho/Persp text), and
  // presets + tools share one compact toolbar row on mobile.
  await expect(
    page.getByRole("button", { name: "Hide orientation cube" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(orthoButton).toHaveText("");
  await expect(
    page.getByRole("button", { name: "Perspective view" }),
  ).toHaveText("");
  const [presetsBox, orthoBox, stripBox] = await Promise.all([
    viewPresets.boundingBox(),
    orthoButton.boundingBox(),
    strip.boundingBox(),
  ]);
  expect(presetsBox).not.toBeNull();
  expect(orthoBox).not.toBeNull();
  expect(stripBox).not.toBeNull();
  expect(Math.abs(presetsBox!.y - orthoBox!.y)).toBeLessThan(8);
  expect(stripBox!.y + stripBox!.height).toBeLessThanOrEqual(presetsBox!.y);

  // The one-time gesture hint also stays clear of strip/presets/tools.
  const gestureHint = page.locator("p", { hasText: "Drag to rotate" });
  if (await gestureHint.isVisible().catch(() => false)) {
    expect(await overlaps(gestureHint, strip)).toBe(false);
    expect(await overlaps(gestureHint, viewPresets)).toBe(false);
    expect(await overlaps(gestureHint, orthoButton)).toBe(false);
  }
  // The dimension strip itself clears the wrapped toolbar.
  expect(await overlaps(strip, viewPresets)).toBe(false);
  expect(await overlaps(strip, orthoButton)).toBe(false);

  const enableExperiment = async (name: string) => {
    await page.getByRole("button", { name: "Experimental menu" }).click();
    await page.getByRole("menuitemcheckbox", { name }).click();
    await page.keyboard.press("Escape");
  };
  await enableExperiment("Enable direct manipulation dimension handles");

  const notice = page.getByTestId("direct-manipulation-no-handles");
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(
    "No drag handles for this model — adjust in Customize.",
  );
  // Sticky off: the notice is its own row under the canvas.
  for (const control of [strip, viewPresets, fitButton, orthoButton]) {
    expect(await overlaps(notice, control)).toBe(false);
  }

  // Sticky on: same guarantee in the pinned layout.
  await enableExperiment("Enable sticky 3D view on mobile");
  await expect(workspace).toHaveAttribute("data-sticky-viewer", "true");
  await expect(notice).toBeVisible();
  for (const control of [strip, viewPresets, fitButton, orthoButton]) {
    expect(await overlaps(notice, control)).toBe(false);
  }

  // Dismissing is remembered for this model: toggling the experiment
  // off and on does not bring the notice back.
  await page
    .getByRole("button", { name: "Dismiss drag handles notice" })
    .click();
  await expect(notice).toHaveCount(0);
  await enableExperiment("Enable direct manipulation dimension handles");
  await enableExperiment("Enable direct manipulation dimension handles");
  await expect(notice).toHaveCount(0);
});
