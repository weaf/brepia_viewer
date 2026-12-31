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
//
// Preview image entries also carry pixel dimensions ([path, size, sha,
// width, height]), probed here from the image headers with a small
// ranged request. The gallery card leads its carousel with the photo
// whose aspect ratio is closest to the card's 16/9 frame; the tree API
// has no dimensions, so live catalogs reuse these by blob SHA and the
// visitor never downloads images just to measure them.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const repositories = JSON.parse(
  readFileSync(join(root, "src/lib/modelRepositories.json"), "utf8"),
);

const snapshot = { generatedAt: new Date().toISOString(), repositories: {} };

/** Pixel dimensions from PNG/JPEG/WebP header bytes, or null. */
function imageDimensions(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // PNG: IHDR width/height at fixed offsets.
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  // WebP: VP8X canvas size, VP8L packed size, or VP8 frame size.
  if (
    bytes.length >= 30 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  ) {
    const kind = String.fromCharCode(...bytes.slice(12, 16));
    if (kind === "VP8X") {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      return { width, height };
    }
    if (kind === "VP8L" && bytes[20] === 0x2f) {
      const bits = view.getUint32(21, true);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
    }
    if (kind === "VP8 " && bytes.length >= 30) {
      return {
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      };
    }
    return null;
  }
  // JPEG: walk segments to a start-of-frame marker.
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) return null;
      const marker = bytes[offset + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
      }
      offset += 2 + view.getUint16(offset + 2);
    }
  }
  return null;
}

async function probeDimensions(source, path) {
  const url =
    `https://raw.githubusercontent.com/${encodeURIComponent(source.owner)}/` +
    `${encodeURIComponent(source.repository)}/${encodeURIComponent(source.branch)}/` +
    path.split("/").map(encodeURIComponent).join("/");
  try {
    const response = await fetch(url, { headers: { Range: "bytes=0-262143" } });
    if (!response.ok) return null;
    const dimensions = imageDimensions(new Uint8Array(await response.arrayBuffer()));
    return dimensions?.width > 0 && dimensions?.height > 0 ? dimensions : null;
  } catch {
    return null;
  }
}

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
  // as compact [path, size, sha] tuples; preview images get pixel
  // dimensions appended when the header probe succeeds.
  const kept = payload.tree.filter(
    (entry) =>
      entry.type === "blob" &&
      typeof entry.path === "string" &&
      /\.(scad|json|jpe?g|png|webp|stl)$/i.test(entry.path) &&
      Number.isSafeInteger(entry.size) &&
      entry.size >= 0 &&
      typeof entry.sha === "string" &&
      /^[a-f0-9]{40}$/i.test(entry.sha),
  );
  const entries = [];
  for (const entry of kept) {
    if (/\.(jpe?g|png|webp)$/i.test(entry.path)) {
      const dimensions = await probeDimensions(source, entry.path);
      entries.push(
        dimensions
          ? [entry.path, entry.size, entry.sha, dimensions.width, dimensions.height]
          : [entry.path, entry.size, entry.sha],
      );
    } else {
      entries.push([entry.path, entry.size, entry.sha]);
    }
  }
  entries.sort((left, right) => left[0].localeCompare(right[0]));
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
