import { defineConfig, devices } from "@playwright/test";

// Cross-browser core flow only. The many feature-specific Chromium smoke
// scripts in .github/scripts stay as they are; this suite proves the
// gallery -> upload -> render -> export path in Chromium, Firefox and
// WebKit, where WASM, IndexedDB and file-picker behavior differ.
// Prerequisite: STATIC_VIEWER=1 VITE_STATIC_VIEWER=1 npm run build
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://127.0.0.1:4180",
    serviceWorkers: "block",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node scripts/serve-static.mjs 4180 .output/public",
    url: "http://127.0.0.1:4180/",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Sandboxed environments may provide a system Chromium instead of
        // the Playwright download.
        ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
          ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } }
          : {}),
      },
    },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
