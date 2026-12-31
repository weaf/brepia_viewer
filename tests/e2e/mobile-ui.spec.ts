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
  await expect(page.getByText(/Pick a model and make it yours/)).toBeVisible();
  await expect(page.getByText("Download your file")).toBeVisible();
  await expect(page.getByLabel("Search models")).toBeVisible();
  // Header controls fit on one row on mobile: light/dark, Advanced,
  // Upload, Recent and More share one baseline with 44px touch targets.
  const headerActions = page.getByTestId("gallery-header-actions");
  const headerButtons = [
    page.getByTestId("color-mode-toggle"),
    page.getByRole("button", { name: "Advanced menu" }),
    page.getByRole("button", { name: "Upload model", exact: true }).first(),
    // Recent only renders when something was opened before; a fresh
    // profile has none, so it is checked only when present below.
    page.getByRole("button", { name: "More gallery actions" }),
  ];
  const headerBox = await headerActions.boundingBox();
  expect(headerBox).not.toBeNull();
  for (const button of headerButtons) {
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
    // Same row: every control starts within the header row's band.
    expect(Math.abs(box!.y - headerBox!.y)).toBeLessThan(2);
  }
  expect(headerBox!.height).toBeLessThanOrEqual(48);
  const recentButton = page.getByRole("button", { name: "Recently opened models" });
  if (await recentButton.count()) {
    const recentBox = await recentButton.boundingBox();
    expect(recentBox).not.toBeNull();
    expect(Math.abs(recentBox!.y - headerBox!.y)).toBeLessThan(2);
  }
  // The "Good first models" section is gone.
  await expect(page.getByRole("heading", { name: "Good first models" })).toHaveCount(0);
  // Repository photos in card carousels show the whole photo
  // (object-fit: contain), never a cover-crop that hides the model.
  const carouselPhoto = page.locator("[data-preview-carousel] img[data-preview-photo]").first();
  await expect(carouselPhoto).toBeAttached();
  await expect
    .poll(() => carouselPhoto.evaluate((img) => getComputedStyle(img).objectFit))
    .toBe("contain");
  // The carousel leads with the photo closest to the card's 16/9
  // frame: Snake's narrow portrait strip must not be first when a
  // landscape photo exists in the same folder.
  await page.getByLabel("Search models").fill("snake");
  const snakePhoto = page
    .locator("[data-preview-carousel] img[data-preview-photo]")
    .first();
  await expect(snakePhoto).toBeAttached();
  await expect
    .poll(() => snakePhoto.getAttribute("src"))
    .toContain("20260517_092200.jpg");
  await page.getByLabel("Search models").fill("");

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

  // One short header row. Download is the primary action, Order print
  // secondary beside it; Share/Save yield to the More menu on
  // mobile so the model name keeps a usable one-line column.
  const header = page.getByTestId("model-editor-header");
  await expect(header).toBeVisible();
  const headerBox = await header.boundingBox();
  expect(headerBox).not.toBeNull();
  expect(headerBox!.height).toBeLessThan(70);
  const exportButton = page.getByRole("button", { name: "Download model file" });
  await expect(exportButton).toBeVisible();
  await expect(exportButton.locator("span")).toBeVisible();
  const modelName = page.getByTestId("model-editor-name");
  await expect(modelName).toHaveText("A Very Long Model Name For The Mobile Header");
  const nameBox = await modelName.boundingBox();
  expect(nameBox).not.toBeNull();
  expect(nameBox!.height).toBeLessThan(24);
  // Secondary header controls moved to the More menu on mobile, so
  // even a long name gets a wide column instead of truncating to a
  // few characters (e.g. "The…").
  expect(nameBox!.width).toBeGreaterThan(100);
  await expect(page.getByTestId("autosave-indicator")).toContainText(
    "Changes save automatically",
  );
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
  // Save locally is not a header button on mobile any more.
  await expect(
    header.getByRole("button", { name: "Save locally", exact: true }),
  ).toBeHidden();
  // Download is primary (filled, first), Order print secondary
  // (outline, after it) but still visible without opening a menu, and
  // ordering always confirms before the model leaves brepia viewer.
  const orderButton = page.getByRole("button", { name: "Order print", exact: true });
  await expect(orderButton).toBeVisible();
  await expect(exportButton).toHaveClass(/bg-brepia-primary-button/);
  await expect(orderButton).not.toHaveClass(/bg-brepia-primary-button/);
  const [downloadBox, orderBox] = await Promise.all([
    exportButton.boundingBox(),
    orderButton.boundingBox(),
  ]);
  expect(downloadBox).not.toBeNull();
  expect(orderBox).not.toBeNull();
  expect(downloadBox!.x).toBeLessThan(orderBox!.x);
  await expect(orderButton).toBeEnabled({ timeout: 60_000 });
  await orderButton.click();
  await expect(page.getByRole("dialog")).toContainText("You are leaving brepia viewer");
  await page.getByRole("button", { name: "Stay here" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Clear local data is not a header icon next to Save any more; it lives
  // in the More menu's danger zone.
  await expect(header.getByRole("button", { name: "Clear local data" })).toHaveCount(0);
  const moreButton = page.getByRole("button", { name: "More editor actions" });
  await expect(moreButton).toBeVisible();
  // Save locally lives in the More menu on mobile. (Firefox mobile
  // emulation does not open the Radix menu on tap; Chromium covers it.)
  if (browserName === "chromium") {
    await moreButton.click();
    await expect(
      page.getByRole("menuitem", { name: /Save locally/ }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  }
  for (const button of [exportButton, orderButton, moreButton]) {
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }

  const infoTab = page.getByRole("tab", { name: /Model info/ });
  await expect(infoTab).toBeVisible({ timeout: 60_000 });
  // Icon-only tab next to Gradient; sections are not visible before selecting it.
  await expect(infoTab).toContainText("Info");
  // The tab is called Customize (not Source) and fits on one row with
  // Gradient and the info icon without wrapping.
  const customizeTab = page.getByRole("tab", { name: "Customize" });
  const gradientTab = page.getByRole("tab", { name: "Gradient (advanced)" });
  // Tabs and the icon row share one row on mobile.
  const controlsRow = page.getByTestId("model-controls-row");
  const rowBox = await controlsRow.boundingBox();
  expect(rowBox).not.toBeNull();
  expect(rowBox!.height).toBeLessThanOrEqual(60);
  for (const control of [
    page.getByRole("tab", { name: "Customize" }),
    gradientTab,
    page.getByTestId("model-info-tab"),
    page.getByRole("button", { name: /saved variants/i }),
    page.getByRole("button", { name: /version history/i }),
    page.getByRole("button", { name: /project files and code/i }),
    page.getByRole("button", { name: /layout/i }),
  ]) {
    const box = await control.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(box!.y - rowBox!.y)).toBeLessThan(8);
  }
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
  // The info tab leads with the ready verdict, size and colors;
  // Parts & colors follows it.
  await expect(page.getByTestId("print-readiness")).toContainText(
    "Ready to print ✓",
  );
  const infoOrder = await page.evaluate(() => {
    const readiness = document.querySelector('[data-testid="print-readiness"]');
    const parts = document.querySelector('[data-testid="off-component-inspector"]');
    if (!readiness || !parts) return "missing";
    return readiness.compareDocumentPosition(parts) &
      Node.DOCUMENT_POSITION_FOLLOWING
      ? "readiness-first"
      : "parts-first";
  });
  expect(infoOrder).toBe("readiness-first");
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

  // Project files sit behind the Files & code toggle beside Presets.
  await page.getByRole("button", { name: "Show project files and code" }).click();
  await expect(page.getByTestId("project-file-row")).toHaveCount(1);
  await expect(page.getByTestId("project-file-row")).toContainText("cube.scad");
  await expect(page.getByRole("button", { name: "Edit cube.scad" })).toBeVisible();
  // The panel opens directly under the tab/icon row, above the
  // parameter groups — not after them.
  const filesPanelBox = await page.locator("#project-files-panel").boundingBox();
  const controlsRowBox = await page.getByTestId("model-controls-row").boundingBox();
  const parametersBox = await page
    .getByRole("heading", { name: "Customize", exact: true })
    .boundingBox();
  expect(filesPanelBox).not.toBeNull();
  expect(controlsRowBox).not.toBeNull();
  expect(parametersBox).not.toBeNull();
  expect(filesPanelBox!.y).toBeGreaterThanOrEqual(
    controlsRowBox!.y + controlsRowBox!.height - 2,
  );
  expect(filesPanelBox!.y).toBeLessThan(parametersBox!.y);

  // 5.1 + 5.1.1: presets closed by default; Presets/History/Scroll are
  // 44px icons on the same row as the tabs.
  await expect(page.getByTestId("saved-variants-panel")).toHaveCount(0);
  const presetsButton = page.getByRole("button", { name: "Show saved variants" });
  const historyButton = page.getByRole("button", { name: "Show version history" });
  const scrollButton = page.getByRole("button", { name: /viewer and parameters layout/ });
  const filesButton = page.getByRole("button", { name: "Hide project files and code" });
  for (const button of [presetsButton, historyButton, filesButton, scrollButton]) {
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
  const filesBox = await filesButton.boundingBox();
  expect(Math.abs(presetsBox!.y - historyBox!.y)).toBeLessThan(2);
  expect(Math.abs(presetsBox!.y - filesBox!.y)).toBeLessThan(2);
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
  // Save locally is in this same More menu on mobile, not a header button.
  await page.getByRole("button", { name: "More editor actions" }).click();
  await expect(page.getByRole("menuitem", { name: /Save locally/ })).toBeVisible();
  await page.keyboard.press("Escape");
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
  await expect(page.getByRole("button", { name: "Download model file" })).toBeEnabled({
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "Download model file" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  // One plain default first, no Recommended badge anywhere, and no
  // duplicate Order print inside the Download menu.
  const items = page.getByRole("menuitem");
  await expect(items.first()).toContainText("Download file for printing (.3MF)");
  await expect(page.getByRole("menu")).not.toContainText("Recommended");
  await expect(page.getByRole("menuitem", { name: /Order print/ })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: /\.STL/ })).toHaveCount(0);

  // Other formats / printer-specific choices stay collapsed until expanded.
  await expect(page.getByRole("menuitem", { name: /\.SCAD/ })).toHaveCount(0);
  await page.getByRole("menuitem", { name: /Other formats/ }).click();
  await expect(page.getByRole("menuitem", { name: /\.STL/ })).toContainText(
    "colors are lost",
  );
  await expect(
    page.getByRole("menuitem", { name: "Orca Color: Single Object" }),
  ).toContainText("model colors as filament painting");
  const scadItem = page.getByRole("menuitem", { name: /\.SCAD/ });
  await expect(scadItem).toBeVisible();
  await expect(scadItem).toContainText("Source code — re-open and edit later");
  const descriptionStyle = await scadItem
    .locator("span", { hasText: "Source code" })
    .evaluate((element) => getComputedStyle(element).whiteSpace);
  expect(descriptionStyle).toBe("normal");
  await page.keyboard.press("Escape");
});

test("scroll lock is on by default on mobile and the choice persists", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Radix menu tap is covered in Chromium");
  // Legacy experiment choices from the removed sticky/handles
  // experiments must be cleaned up, not resurrected.
  await page.addInitScript(() => {
    localStorage.setItem("brepia-experiment-sticky-viewer", "true");
    localStorage.setItem("brepia-experiment-direct-manipulation", "true");
    localStorage.setItem(
      "brepia-no-drag-handles-notice-dismissed",
      JSON.stringify(["megabot"]),
    );
  });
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
  // Locked by default on mobile: the viewer stays at the top while
  // the panels scroll below it. No sticky/handles experiments, no
  // handles and no notice row remain.
  await expect(workspace).toHaveAttribute("data-layout-locked", "true");
  await expect(workspace).not.toHaveAttribute("data-sticky-viewer", /.*/);
  await expect(page.getByTestId("dimension-handle-x")).toHaveCount(0);
  await expect(page.getByTestId("direct-manipulation-no-handles")).toHaveCount(0);
  const lockButton = page.getByRole("button", {
    name: "Unlock viewer and parameters layout",
  });
  await expect(lockButton).toHaveAttribute("aria-pressed", "true");

  // Clean 3D view: no dimension strip, no Front/Top/Side/Fit text
  // pill. Orientation cube visible by default; projection is the
  // restored square/cube icons and Fit is an icon (accessible
  // names, no visible text), all in one compact toolbar row.
  await expect(
    page.getByRole("button", { name: "Hide orientation cube" }),
  ).toHaveAttribute("aria-pressed", "true");
  const fitButton = page.getByTestId("viewer-fit-toolbar-button");
  const orthoButton = page.getByRole("button", { name: "Flat view (true size)" });
  await expect(orthoButton).toHaveText("");
  await expect(
    page.getByRole("button", { name: "3D view (nearer parts look larger)" }),
  ).toHaveText("");
  await expect(page.getByTestId("model-dimension-strip")).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Model view" })).toHaveCount(0);
  await expect(fitButton).toBeVisible({ timeout: 60_000 });
  await expect(fitButton).toContainText("Reset view");
  const [fitBox, orthoBox] = await Promise.all([
    fitButton.boundingBox(),
    orthoButton.boundingBox(),
  ]);
  expect(fitBox).not.toBeNull();
  expect(orthoBox).not.toBeNull();
  expect(Math.abs(fitBox!.y - orthoBox!.y)).toBeLessThan(8);

  // The one-time gesture hint stays clear of the toolbar.
  const gestureHint = page.locator("p", { hasText: "Drag to rotate" });
  if (await gestureHint.isVisible().catch(() => false)) {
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
    expect(await overlaps(gestureHint, fitButton)).toBe(false);
    expect(await overlaps(gestureHint, orthoButton)).toBe(false);
  }

  // The removed experiments are gone from the Advanced menu.
  await page.getByRole("button", { name: "Advanced menu" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(
    page.getByRole("menuitemcheckbox", { name: /sticky/i }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("menuitemcheckbox", { name: /dimension handles/i }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Unlocking works and the choice persists across a reload; the
  // legacy experiment keys are cleaned up.
  await lockButton.click();
  await expect(workspace).toHaveAttribute("data-layout-locked", "false");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();
  const stored = await page.evaluate(() => ({
    lock: localStorage.getItem("brepia-layout-scroll-locked"),
    sticky: localStorage.getItem("brepia-experiment-sticky-viewer"),
    handles: localStorage.getItem("brepia-experiment-direct-manipulation"),
    notice: localStorage.getItem("brepia-no-drag-handles-notice-dismissed"),
  }));
  expect(stored).toEqual({
    lock: "false",
    sticky: null,
    handles: null,
    notice: null,
  });
});

test("dimension box shows model size by default and the toggle persists", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "isMobile emulation unsupported in WebKit");
  const uploadCube = async () => {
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
  };
  await uploadCube();
  // cube([width, 10, 10]) with width = 10: one mm label per axis,
  // visible by default, next to the wireframe box in the 3D view.
  // The labels are canvas-overlay DOM; headless Firefox does not
  // surface them (observed in CI), so label assertions run in
  // Chromium while toggle/persistence/row checks run everywhere.
  if (browserName !== "firefox") {
    for (const [axis, label] of [["x", "Width"], ["y", "Depth"], ["z", "Height"]] as const) {
      await expect(page.getByTestId(`dimension-box-label-${axis}`)).toHaveText(
        `${label} 10.00 mm`,
        { timeout: 60_000 },
      );
    }
  }
  const toggle = page.getByTestId("viewer-dimension-box-toolbar-button");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toHaveAccessibleName("Hide dimension box");
  // The toggle fits the one compact toolbar row with Fit/projection.
  const fitButton = page.getByTestId("viewer-fit-toolbar-button");
  const orthoButton = page.getByRole("button", { name: "Flat view (true size)" });
  const [toggleBox, fitBox, orthoBox] = await Promise.all([
    toggle.boundingBox(),
    fitButton.boundingBox(),
    orthoButton.boundingBox(),
  ]);
  expect(toggleBox).not.toBeNull();
  expect(fitBox).not.toBeNull();
  expect(orthoBox).not.toBeNull();
  expect(Math.abs(toggleBox!.y - fitBox!.y)).toBeLessThan(8);
  expect(Math.abs(toggleBox!.y - orthoBox!.y)).toBeLessThan(8);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("dimension-box-label-x")).toHaveCount(0);
  expect(
    await page.evaluate(() => localStorage.getItem("brepia-dimension-box")),
  ).toBe("false");

  // The choice persists: a fresh visit starts with the box hidden.
  await uploadCube();
  const toggleAgain = page.getByTestId("viewer-dimension-box-toolbar-button");
  await expect(toggleAgain).toHaveAttribute("aria-pressed", "false", {
    timeout: 60_000,
  });
  await expect(page.getByTestId("dimension-box-label-x")).toHaveCount(0);
  await toggleAgain.click();
  await expect(toggleAgain).toHaveAttribute("aria-pressed", "true");
  if (browserName !== "firefox") {
    await expect(page.getByTestId("dimension-box-label-x")).toHaveText(
      "Width 10.00 mm",
      { timeout: 60_000 },
    );
  }
});

test("light/dark toggle applies at once, persists, and dark restores", async ({ page, browserName }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();
  // Cards arrive with the catalog; wait for one before measuring it.
  await expect(page.locator(".brepia-card").first()).toBeVisible();

  const appearance = () =>
    page.evaluate(() => {
      const root = document.documentElement;
      const style = getComputedStyle(root);
      const main = document.querySelector("main");
      const header = main?.querySelector("header");
      const heading = document.querySelector("h1");
      const upload = [...document.querySelectorAll("button, a")].find(
        (button) => button.textContent?.includes("Browse built-in models"),
      );
      return {
        mode: root.dataset.colorMode,
        canvas: getComputedStyle(document.body).backgroundColor,
        mainBackground: main ? getComputedStyle(main).backgroundColor : null,
        headerBackground: header
          ? getComputedStyle(header).backgroundColor
          : null,
        headingColor: heading ? getComputedStyle(heading).color : null,
        uploadBackground: upload
          ? getComputedStyle(upload).backgroundColor
          : null,
        accent: style.getPropertyValue("--brepia-accent").trim(),
        card: (() => {
          const card = document.querySelector(".brepia-card");
          if (!card) return null;
          const cardStyle = getComputedStyle(card);
          return {
            background: cardStyle.backgroundColor,
            borderRadius: cardStyle.borderRadius,
            boxShadow: cardStyle.boxShadow,
          };
        })(),
        stored: localStorage.getItem("brepia-experimental-theme"),
        viewerLightness: localStorage.getItem(
          "brepia.viewer.backgroundLightness",
        ),
      };
    });

  // No choice made: dark, the established canvas and accent, square
  // flat cards -- pixel-identical to the pre-theme look.
  const before = await appearance();
  expect(before.mode).toBe("dark");
  expect(before.canvas).toBe("rgb(25, 26, 26)");
  expect(before.accent).toBe("0 166 255");
  expect(before.card?.borderRadius).toBe("0px");
  expect(before.card?.boxShadow).toBe("none");
  expect(before.stored).toBeNull();

  // The Advanced menu no longer carries theme choices. (Firefox
  // mobile emulation does not open the Radix menu on tap; Chromium
  // covers the menu contents, the toggle flow runs everywhere.)
  if (browserName !== "firefox") {
    await page.getByRole("button", { name: "Advanced menu" }).click();
    await expect(page.getByRole("menu")).toBeVisible();
    await expect(page.getByRole("menuitemradio", { name: /Theme:/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
  }

  // Toggle to light from the header: warm paper page, warm-white
  // cards raised above it, warm ink, petrol accent, persisted.
  const toggle = page.getByTestId("color-mode-toggle");
  await expect(toggle).toHaveAttribute("aria-label", "Switch to light mode");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect.poll(async () => (await appearance()).mode).toBe("light");
  const light = await appearance();
  expect(light.mainBackground).toBe("rgb(233, 230, 222)");
  expect(light.headerBackground).toBe("rgb(233, 230, 222)");
  expect(light.headingColor).toBe("rgb(38, 36, 31)");
  expect(light.card?.background).toBe("rgb(251, 250, 247)");
  expect(light.card?.borderRadius).toBe("16px");
  expect(light.card?.boxShadow).not.toBe("none");
  await expect
    .poll(async () => (await appearance()).uploadBackground)
    .toBe("rgb(14, 110, 107)");
  expect(light.stored).toBe("light");
  expect(light.viewerLightness).toBe("76");
  await expect(toggle).toHaveAttribute("aria-label", "Switch to dark mode");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");

  // Survives a reload (first-paint bootstrap included).
  await page.reload();
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();
  // A warm page reload also refreshes the catalog. Measure the restored
  // card only after it has mounted, just as on the initial visit.
  await expect(page.locator(".brepia-card").first()).toBeVisible();
  const reloaded = await appearance();
  expect(reloaded.mode).toBe("light");
  expect(reloaded.canvas).toBe("rgb(233, 230, 222)");

  // Back to dark restores the established look exactly.
  await page.getByTestId("color-mode-toggle").click();
  await expect.poll(async () => (await appearance()).mode).toBe("dark");
  const restored = await appearance();
  expect(restored.canvas).toBe(before.canvas);
  expect(restored.accent).toBe(before.accent);
  expect(restored.card?.borderRadius).toBe("0px");
  expect(restored.card?.boxShadow).toBe("none");
  expect(restored.stored).toBe("dark");

  // A removed color theme in storage lands on dark, cleaned up.
  await page.evaluate(() =>
    localStorage.setItem("brepia-experimental-theme", "ocean"),
  );
  await page.reload();
  await expect(page.getByRole("heading", { name: "Model gallery" })).toBeVisible();
  const migrated = await appearance();
  expect(migrated.mode).toBe("dark");
  expect(migrated.canvas).toBe("rgb(25, 26, 26)");
  expect(migrated.stored).toBeNull();
});
