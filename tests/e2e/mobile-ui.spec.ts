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

  // Firefox mobile emulation does not open the Radix menu on tap;
  // Chromium covers the menu contents.
  test.skip(browserName === "firefox", "Radix menu tap unsupported in Firefox mobile emulation");
  await page.getByRole("button", { name: "More gallery actions" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Upload folder/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Import from URL/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Clear local data/ })).toBeVisible();
  await page.keyboard.press("Escape");
});

test("mobile viewer hides info sections behind the info tab", async ({ page, browserName }) => {
  // WebKit does not support isMobile emulation for the upload flow here;
  // Chromium and Firefox cover the mobile viewer behavior.
  test.skip(browserName === "webkit", "isMobile emulation unsupported in WebKit");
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

  // The compact, icon-only editor header is the standard: one short row.
  const header = page.getByTestId("model-editor-header");
  await expect(header).toBeVisible();
  const headerBox = await header.boundingBox();
  expect(headerBox).not.toBeNull();
  expect(headerBox!.height).toBeLessThan(70);
  await expect(page.getByRole("button", { name: "Export model" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();

  const infoTab = page.getByRole("tab", { name: /Model info/ });
  await expect(infoTab).toBeVisible({ timeout: 60_000 });
  // Icon-only tab next to Gradient; sections are not visible before selecting it.
  await expect(infoTab).toHaveText("");
  await expect(page.getByTestId("viewer-info-button")).toHaveCount(0);
  await expect(page.getByTestId("print-readiness")).toBeHidden();

  await infoTab.click();
  await expect(infoTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("print-readiness")).toContainText(
    "10.00 × 10.00 × 10.00 mm",
    { timeout: 60_000 },
  );
  await expect(page.getByTestId("openscad-console")).toContainText("hello from cube");

  await page.getByRole("tab", { name: "Source and parameters" }).click();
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
