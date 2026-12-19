// Bundle budget for the gallery shell. Run after `npm run build`.
// Workspace code (Three.js preview, editor, gradient) must stay in lazy
// chunks; if it creeps back into the gallery chunk this check fails.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const assetsDir = ".output/public/assets";
const budgets = [
  // The gallery route chunk: measured ~315 kB after lazy-loading the
  // workspace (was ~935 kB). Budget leaves headroom for gallery features.
  { pattern: /^_layout-.*\.js$/, maxBytes: 400_000, label: "gallery route chunk" },
  // No single non-worker chunk may grow past this; workers load on demand.
  { pattern: /^(?!.*Worker).*\.js$/, maxBytes: 750_000, label: "largest non-worker chunk" },
];

let files;
try {
  files = readdirSync(assetsDir).filter((name) => name.endsWith(".js"));
} catch {
  console.error(`No build output in ${assetsDir}; run npm run build first.`);
  process.exit(1);
}

let failed = false;
for (const { pattern, maxBytes, label } of budgets) {
  for (const name of files.filter((file) => pattern.test(file))) {
    const size = statSync(join(assetsDir, name)).size;
    const status = size <= maxBytes ? "ok" : "OVER BUDGET";
    if (size > maxBytes) failed = true;
    console.log(`${status} ${label}: ${name} ${size} bytes (budget ${maxBytes})`);
  }
}
process.exit(failed ? 1 : 0);
