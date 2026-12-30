import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const cubeScad = [
  "// Width",
  "width = 10; // [5:1:50]",
  'echo("hello from cube");',
  "cube([width, 10, 10]);",
  "",
].join("\n");

test("gallery loads without critical accessibility violations", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Model gallery" }),
  ).toBeVisible();
  await expect(page.getByLabel("Search models")).toBeVisible();

  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (violation) => violation.impact === "critical" || violation.impact === "serious",
  );
  expect(
    serious,
    serious.map((violation) => `${violation.id}: ${violation.help}`).join("\n"),
  ).toEqual([]);
});

test("upload, render and export STL through the export menu", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Model gallery" }),
  ).toBeVisible();

  await page
    .locator('input[type="file"][accept=".scad,.scad.txt"]')
    .setInputFiles({
      name: "cube.scad",
      mimeType: "text/plain",
      buffer: Buffer.from(cubeScad),
    });

  // The workspace opens and OpenSCAD (WASM) renders the model. On
  // desktop the info sections hide behind the info tab by default,
  // exactly as on mobile — no rows under the viewer.
  await expect(page.getByTestId("model-workspace")).toBeVisible();
  const infoTab = page.getByRole("tab", { name: /Model info/ });
  await expect(infoTab).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("print-readiness")).toBeHidden();
  await expect(page.getByTestId("off-component-inspector")).toBeHidden();
  await expect(page.getByTestId("openscad-console")).toBeHidden();
  await infoTab.click();
  await expect(infoTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("print-readiness")).toContainText(
    "10.00 × 10.00 × 10.00 mm",
    { timeout: 60_000 },
  );
  await expect(page.getByTestId("print-readiness")).toContainText("Closed surface");
  await expect(page.getByTestId("off-component-inspector")).toBeVisible();
  await expect(page.getByTestId("openscad-console")).toBeVisible();
  await page.getByRole("tab", { name: "Customize" }).click();
  await expect(page.getByTestId("print-readiness")).toBeHidden();

  const exportButton = page.getByRole("button", { name: "Download model file" });
  await expect(exportButton).toBeEnabled();
  await exportButton.click();
  await page.getByRole("menuitem", { name: /Other formats/ }).click();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: /\.STL/ }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.stl$/i);
  const path = await download.path();
  expect(path).toBeTruthy();
});
