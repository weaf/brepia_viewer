// Regenerate the built-in catalog snapshot baked into the app bundle.
//
// The gallery normally lists built-in models through one unauthenticated
// GitHub API tree request per curated repository. A first-time visitor on
// an IP whose API quota is already exhausted would otherwise see an empty
// gallery, so src/lib/catalogSnapshot.json carries a snapshot of the same
// tree entries (only the .scad/.json blobs the catalog builder reads) as
// an offline fallback. The model files themselves are still fetched from
// raw.githubusercontent.com when opened, so snapshot entries stay usable.
//
// Usage: npm run snapshot:catalog
// Run it whenever a curated repository gains or renames models and the
// fallback should know about them; the fresh API catalog always wins over
// the snapshot at runtime, so a stale snapshot only affects visitors who
// cannot reach the API at all.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const repositories = JSON.parse(
  readFileSync(join(root, "src/lib/modelRepositories.json"), "utf8"),
);

const snapshot = { generatedAt: new Date().toISOString(), repositories: {} };

for (const source of repositories) {
  const url =
    `https://api.github.com/repos/${encodeURIComponent(source.owner)}` +
    `/${encodeURIComponent(source.repository)}/git/trees/` +
    `${encodeURIComponent(source.branch)}?recursive=1`;
  const response = await fetch(url, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!response.ok) {
    console.error(
      `Could not fetch ${source.id} catalog (HTTP ${response.status}); ` +
        "snapshot not updated.",
    );
    process.exit(1);
  }
  const payload = await response.json();
  if (payload.truncated || !Array.isArray(payload.tree)) {
    console.error(`Incomplete tree for ${source.id}; snapshot not updated.`);
    process.exit(1);
  }
  // Keep exactly the entries buildBuiltInModels reads: .scad models,
  // sibling .json preset files, preview images and small STL meshes,
  // as compact [path, size, sha] tuples.
  const entries = payload.tree
    .filter(
      (entry) =>
        entry.type === "blob" &&
        typeof entry.path === "string" &&
        /\.(scad|json|jpe?g|png|webp|stl)$/i.test(entry.path) &&
        Number.isSafeInteger(entry.size) &&
        entry.size >= 0 &&
        typeof entry.sha === "string" &&
        /^[a-f0-9]{40}$/i.test(entry.sha),
    )
    .map((entry) => [entry.path, entry.size, entry.sha])
    .sort((left, right) => left[0].localeCompare(right[0]));
  if (!entries.some(([path]) => /\.scad$/i.test(path))) {
    console.error(`No .scad models found for ${source.id}; snapshot not updated.`);
    process.exit(1);
  }
  snapshot.repositories[source.id] = { treeSha: payload.sha, entries };
  console.log(`${source.id}: ${entries.length} entries`);
}

const target = join(root, "src/lib/catalogSnapshot.json");
writeFileSync(target, `${JSON.stringify(snapshot, null, 1)}\n`);
console.log(`Wrote ${target}`);
