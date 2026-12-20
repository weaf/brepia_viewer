import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { readFile, mkdir } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import path from 'node:path';

const root = path.resolve('.output/public');
const port = 4184;
const origin = 'http://127.0.0.1:' + port;
const evidence = process.env.RUNNER_TEMP
  ? path.join(process.env.RUNNER_TEMP, 'viewer-fast-preview-evidence')
  : path.resolve('.output/fast-preview-evidence');
await mkdir(evidence, { recursive: true });
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', root], {
  stdio: 'ignore',
});
let browser;
const reports = [];
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(origin)).ok) { ready = true; break; }
    } catch {
      // The isolated HTTP server may still be starting.
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (!ready) throw new Error('Static test server did not become available');
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--disable-dev-shm-usage', '--enable-unsafe-swiftshader'] });

  for (const device of [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'mobile', width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({
      viewport: { width: device.width, height: device.height },
      acceptDownloads: true, serviceWorkers: 'block',
    });
    // Keep the unrelated public GitHub gallery deterministic.
    await context.route("https://api.github.com/repos/Noty-design/Parametric-designs/git/trees/**", route => route.fulfill({
      status:200, contentType:"application/json",
      body:JSON.stringify({truncated:false,tree:[]}),
    }));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.goto(origin, { waitUntil: 'domcontentloaded' });
      await page.getByText('Model gallery', { exact: true }).first().waitFor();
      await page.locator('input[type="file"][accept=".scad,.scad.txt"]').setInputFiles({
        name: 'fast-preview-color-test.scad',
        mimeType: 'text/plain',
        buffer: Buffer.from('/* [Shape] */\nsize = 10; // [5:1:20]\ncolor("red") cube([size,size,size]);\n'),
      });
      await page.getByText('Source and parameters', { exact: true }).first().waitFor({ timeout: 30000 });
      if (device.name === 'mobile') {
        // Viewer info sections hide behind the info button on mobile.
        await page.getByTestId('model-info-tab').waitFor({ timeout: 60000 });
        await page.getByTestId('model-info-tab').click();
      }
      await page.getByTestId('off-component-inspector').waitFor({ timeout: 60000 });
      if (device.mobile || device.name === 'mobile') await page.getByRole('tab', { name: 'Source and parameters' }).click();
      await page.screenshot({ path: path.join(evidence, device.name + '-default-colors.png') });
      const experimental = page.getByRole('button', { name: 'Experimental menu' });
      const openExperimental = async () => {
        // An upload success notification can overlap the mobile toolbar.
        // Dismiss notifications through their own Close controls, then tap
        // the real Experimental trigger without forced hit testing.
        await page.locator('[toast-close]').evaluateAll(buttons => buttons.forEach(button => button.click()));
        await experimental.click();
        await page.getByRole('menuitemcheckbox', { name: 'Enable fast STL-only preview' }).waitFor({ state:'visible' });
      };
      // External GitHub catalog rate-limit toasts may overlay this trigger in CI.
      // Real unforced taps are separately verified in the Saved Variants browser test.
      await openExperimental();
      if (await page.getByRole('menuitem', { name: 'Open parametric chain generator' }).count() !== 0) {
        throw new Error('Duplicate chain generator action remains in Experimental');
      }
      if (await page.getByRole('menuitemcheckbox', { name: 'Enable visual move and diagnostics' }).count()) {
        throw new Error('Move unexpectedly remains in Experimental');
      }
      // Capacity selection is session-local and independent of fast preview.
      const capacity = (limit) => page.getByRole('menuitemradio', { name: 'Mesh output limit ' + limit + ' MiB', exact: true });
      if (await capacity(128).getAttribute('data-state') !== 'checked') throw new Error('Expected default capacity 128 MiB');
      for (const limit of [64, 256, 512, 128]) {
        await capacity(limit).click();
        await openExperimental();
        if (await capacity(limit).getAttribute('data-state') !== 'checked') throw new Error('Capacity did not update: ' + limit);
      }
      await page.screenshot({ path: path.join(evidence, device.name + '-mesh-capacity-menu.png') });
      const fastToggle = page.getByRole('menuitemcheckbox', { name: 'Enable fast STL-only preview' });
      await fastToggle.waitFor();
      if ((await fastToggle.getAttribute('data-state')) !== 'unchecked') throw new Error('Fast preview unexpectedly enabled');
      await fastToggle.click();
      await page.getByTestId('fast-preview-color-notice').waitFor({ timeout: 45000 });
      if (await page.getByTestId('visual-move-preview').count()) {
        throw new Error('Fast preview incorrectly enabled visual movement');
      }
      await page.waitForFunction(() => {
        const diagnostics = document.querySelector('[data-testid="experimental-preview-diagnostics"]');
        const field = [...(diagnostics?.querySelectorAll('dt') ?? [])]
          .find(element => element.textContent?.trim() === 'OFF size');
        return field?.nextElementSibling?.textContent?.trim() === 'Unavailable';
      }, null, { timeout: 45000 });
      if (await page.getByTestId('off-component-inspector').count() !== 0) {
        throw new Error('Stale OFF color inspector remained in fast mode');
      }
      // The profiling rows are Experimental-only and must describe the
      // completed fast render, not stale data from the previous full render.
      const profiler = await page.waitForFunction(() => {
        const ids = [
          'preview-round-trip-duration',
          'preview-wasm-init-duration',
          'preview-font-duration',
          'preview-cached-files-duration',
          'preview-project-mount-duration',
          'preview-library-duration',
          'preview-call-main-duration',
          'preview-output-read-duration',
        ];
        const values = ids.map(id => document.querySelector('[data-testid="' + id + '"]')?.textContent?.trim() ?? '');
        if (!values.every(value => /^\d+(?:\.\d+)? (ms|s)$/.test(value))) return false;
        return Object.fromEntries(ids.map((id, i) => [id, values[i]]));
      }, null, { timeout: 45000 });
      const profilerRows = await profiler.jsonValue();
      const kernel = profilerRows['preview-call-main-duration'];
      if (!kernel || kernel.startsWith('0.00 ')) throw new Error('Missing geometry kernel measurement');
      console.log('COMPILER_PHASES ' + JSON.stringify({ device: device.name, phases: profilerRows }));
      const previewPane = page.getByRole('region', { name: '3D model preview' });
      const geometryCanvas = previewPane.locator('canvas');
      await geometryCanvas.waitFor({ state: 'visible', timeout: 30000 });
      await page.screenshot({ path: path.join(evidence, device.name + '-fast-stl.png') });

      // Rapid numeric commits must coalesce to the newest project. The plain
      // 3MF uses the *current preview STL* without recompiling, so checking
      // its bounding box detects stale/out-of-order rendered geometry.
      const sizeInput = page.getByRole('textbox', { name: 'Size', exact: true });
      for (const value of ['12', '14', '18']) {
        await sizeInput.fill(value);
        await sizeInput.blur();
      }
      await page.waitForTimeout(1000);
      await page.getByRole('button', { name: 'Export model' }).click();
      const [plainDownload] = await Promise.all([
        page.waitForEvent('download', { timeout: 30000 }),
        page.getByRole('menuitem', { name: /\.3MF.*3D Manufacturing Format/ }).click(),
      ]);
      const plainPath = path.join(evidence, device.name + '-latest-geometry.3mf');
      await plainDownload.saveAs(plainPath);
      const plainZip = unzipSync(new Uint8Array(await readFile(plainPath)));
      const plainXml = new TextDecoder().decode(plainZip['3D/3dmodel.model']);
      const xs = [...plainXml.matchAll(/<vertex x="([^"]+)"/g)].map(match => Number(match[1]));
      if (xs.length === 0 || Math.abs(Math.max(...xs) - Math.min(...xs) - 18) > 0.01) {
        throw new Error('Fast preview returned obsolete geometry after quick parameter commits');
      }

      // The export must still obtain full OFF colors on demand, rather
      // than silently turning a colored model into a monochrome 3MF.
      await page.getByRole('button', { name: 'Export model' }).click();
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 50000 }),
        page.getByRole('menuitem', { name: 'Orca Color: Single Object' }).click(),
      ]);
      const file = path.join(evidence, device.name + '-fast-preview.orca.3mf');
      await download.saveAs(file);
      const zip = unzipSync(new Uint8Array(await readFile(file)));
      const xml = new TextDecoder().decode(zip['3D/3dmodel.model']);
      if (!xml.includes('<triangle ') || !xml.includes('unit="millimeter"') ||
          !xml.includes('<m:color color="#FF0000FF"/>')) {
        throw new Error('Invalid or monochrome 3MF after fast preview');
      }

      // External GitHub catalog rate-limit toasts may overlay this trigger in CI.
      // Real unforced taps are separately verified in the Saved Variants browser test.
      await openExperimental();
      const enabledFast = page.getByRole('menuitemcheckbox', { name: 'Enable fast STL-only preview' });
      if (await enabledFast.getAttribute('data-state') !== 'checked') throw new Error('Fast state did not persist in session');
      await enabledFast.click();
      if (device.name === 'mobile') await page.getByTestId('model-info-tab').click();
      await page.getByTestId('off-component-inspector').waitFor({ timeout: 50000 });
      if (device.name === 'mobile') await page.getByRole('tab', { name: 'Source and parameters' }).click();
      if (await page.getByTestId('fast-preview-color-notice').count()) {
        throw new Error('Fast-preview warning remained when disabled');
      }
      await page.screenshot({ path: path.join(evidence, device.name + '-restored-colors.png') });

       // Move is a standard viewer tool; Fast remains a separate experiment.
       const move = page.getByRole('button', { name: 'Preview visual movement' });
       await move.waitFor({ state: 'visible' });
       await move.click();
       if (await move.getAttribute('aria-pressed') !== 'true') throw new Error('Move toolbar did not activate');
       await openExperimental();
       if (await page.getByRole('menuitemcheckbox', { name: 'Enable fast STL-only preview' }).getAttribute('data-state') !== 'unchecked') {
         throw new Error('Move unexpectedly activated fast preview');
       }
       await page.keyboard.press('Escape');
       await move.click();
       if (await move.getAttribute('aria-pressed') !== 'false') throw new Error('Move toolbar did not deactivate');
      if (errors.length) throw new Error('Browser errors: ' + errors.join('; '));
      reports.push({ device: device.name, status: 'PASS', canvas: await geometryCanvas.count(),
        orca3mfBytes: (await readFile(file)).byteLength });
      console.log('FAST_PREVIEW_PASS ' + JSON.stringify(reports.at(-1)));
    } finally {
      await context.close();
    }
  }
} catch (error) {
  console.error('FAST_PREVIEW_FAIL', error?.stack ?? String(error));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
console.log('FAST_PREVIEW_RESULTS=' + JSON.stringify(reports));
