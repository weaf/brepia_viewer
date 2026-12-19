// Merge per-shard coverage-final.json files, print totals, and enforce the
// thresholds declared in vite.config.ts (parsed, not imported: loading the
// Vite config in this job pulls in the Nitro plugin, which broke the
// previous `vitest --merge-reports` approach in CI).
//
// Usage: node scripts/merge-coverage.mjs <dir-with-shard-artifacts>
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import libCoverage from "istanbul-lib-coverage";

const root = process.argv[2] ?? ".vitest-reports";

function findCoverageFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...findCoverageFiles(path));
    else if (entry.name === "coverage-final.json") found.push(path);
  }
  return found;
}

const files = existsSync(root) ? findCoverageFiles(root) : [];
if (files.length === 0) {
  console.error(`No coverage-final.json files found under ${root}`);
  process.exit(1);
}

const map = libCoverage.createCoverageMap({});
for (const file of files) {
  map.merge(JSON.parse(readFileSync(file, "utf8")));
}
console.log(`Merged ${files.length} shard coverage files.`);

const summary = map.getCoverageSummary();
const totals = {};
for (const key of ["lines", "statements", "functions", "branches"]) {
  totals[key] = summary[key];
  console.log(
    `${key}=${summary[key].pct}% (${summary[key].covered}/${summary[key].total})`,
  );
}

// Thresholds live in vite.config.ts coverage.thresholds; parse the numbers.
const config = readFileSync("vite.config.ts", "utf8");
const block = config.match(/thresholds:\s*\{([^}]*)\}/);
let failed = false;
if (block) {
  for (const key of Object.keys(totals)) {
    const match = block[1].match(new RegExp(`${key}:\\s*([0-9.]+)`));
    if (!match) continue;
    const threshold = Number(match[1]);
    if (totals[key].pct < threshold) {
      console.error(
        `Coverage threshold not met: ${key} ${totals[key].pct}% < ${threshold}%`,
      );
      failed = true;
    }
  }
} else {
  console.log("No thresholds configured yet; reporting totals only.");
}
process.exit(failed ? 1 : 0);
