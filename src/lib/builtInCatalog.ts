import { chooseSiblingCustomizerJson } from "@/lib/githubCustomizerJson";
import {
  getModelRepository,
  modelRepositoryRawUrl,
  modelRepositoryTreeUrl,
  type ModelRepositoryConfig,
} from "@/lib/modelRepositories";
import catalogSnapshot from "./catalogSnapshot.json";

export type BuiltInModel = {
  repositoryId: string;
  path: string;
  name: string;
  category: string;
  size: number;
  sha: string;
  url: string;
  presetPath?: string;
  presetSha?: string;
  presetSize?: number;
  /**
   * Fingerprint of every blob that can change this model's thumbnail:
   * the entry file, its preset and every other file in the model's
   * folder (dependencies/assets live there) plus root-level files
   * (shared libraries). Derived from the catalog tree's blob SHAs, so
   * the gallery can tell whether the locally cached thumbnail is still
   * current without downloading the model first. Optional because
   * catalogs cached by older app versions do not carry it.
   */
  thumbnailRevision?: string;
  /**
   * Repository photos/renders in the model's folder, capped. The
   * first is the one whose aspect ratio is closest to the card's
   * 16/9 frame (when dimensions are known), so a narrow portrait
   * photo does not lead the carousel when a landscape one exists;
   * the rest keep the size order (small webp/collage before multi-MB
   * camera photos). When present the gallery card shows these as a
   * carousel and never renders a thumbnail by compiling the model.
   */
  previewImages?: { path: string; size: number; sha: string }[];
  /**
   * Smallest repository STL in the model's folder when it is cheap
   * enough to download and render directly (no OpenSCAD compile).
   * Only used when the model has no preview images.
   */
  previewMesh?: { path: string; size: number; sha: string };
  /** Git tree identity for versioned dependency and asset requests. */
  treeSha?: string;
};

/** One blob entry of a GitHub git-tree response (or of the snapshot). */
export type CatalogTreeEntry = {
  path?: unknown;
  type?: unknown;
  size?: unknown;
  sha?: unknown;
  /** Pixel dimensions for preview images, when known. The GitHub
   * tree API does not carry them; the bundled snapshot does (the
   * generator probes image headers once), and live catalogs reuse
   * those dimensions by blob SHA. */
  width?: unknown;
  height?: unknown;
};

const CARD_ASPECT = 16 / 9;

let bundledImageDimensions: Map<string, { width: number; height: number }> | null =
  null;

/** Image dimensions baked into the bundled snapshot, by blob SHA. */
function snapshotImageDimensions(): Map<string, { width: number; height: number }> {
  if (bundledImageDimensions) return bundledImageDimensions;
  const dimensions = new Map<string, { width: number; height: number }>();
  const repositories = (catalogSnapshot as { repositories?: unknown }).repositories;
  if (repositories && typeof repositories === "object") {
    for (const repository of Object.values(repositories)) {
      const entries = (repository as { entries?: unknown }).entries;
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (!Array.isArray(entry) || entry.length !== 5) continue;
        const [, , sha, width, height] = entry as unknown[];
        if (
          typeof sha === "string" &&
          typeof width === "number" && width > 0 &&
          typeof height === "number" && height > 0
        ) {
          dimensions.set(sha, { width, height });
        }
      }
    }
  }
  bundledImageDimensions = dimensions;
  return dimensions;
}

/**
 * Order preview images for the card carousel: the image whose aspect
 * ratio is closest to the card's 16/9 frame first (log distance, so
 * portrait and panorama misses weigh equally), the rest in their
 * incoming order. Images without known dimensions keep their place
 * and never lead over a measured one; with no dimensions at all the
 * order is unchanged.
 */
export function orderPreviewImages<T extends { width?: number; height?: number }>(
  images: readonly T[],
): T[] {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  images.forEach((image, index) => {
    if (!image.width || !image.height) return;
    const distance = Math.abs(Math.log(image.width / image.height / CARD_ASPECT));
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  });
  if (best <= 0) return [...images];
  return [images[best], ...images.filter((_, index) => index !== best)];
}

/**
 * Build the gallery models for one curated repository from its git tree.
 * The same builder serves the live GitHub API response and the snapshot
 * baked into the bundle, so both paths produce identical models (preset
 * JSON pairing included) for the same tree.
 */
export function buildBuiltInModels(
  source: ModelRepositoryConfig,
  tree: readonly CatalogTreeEntry[],
): BuiltInModel[] {
  const prefix = source.path ? `${source.path}/` : "";
  const jsonFiles = tree.flatMap((item) =>
    item.type === "blob" && typeof item.path === "string" &&
    item.path.toLowerCase().endsWith(".json") &&
    typeof item.size === "number" && Number.isSafeInteger(item.size) &&
    typeof item.sha === "string" && /^[a-f0-9]{40}$/i.test(item.sha)
      ? [{ path: item.path, sha: item.sha, size: item.size }]
      : []);
  const githubScadPaths = tree.flatMap((item) =>
    item.type === "blob" && typeof item.path === "string" &&
    /\.scad$/i.test(item.path) ? [item.path] : []);
  const knownDimensions = snapshotImageDimensions();
  const blobs = tree.flatMap((item) =>
    item.type === "blob" && typeof item.path === "string" &&
    typeof item.sha === "string" && /^[a-f0-9]{40}$/i.test(item.sha)
      ? [{
          path: item.path.replace(/\\/g, "/"),
          sha: item.sha,
          size: typeof item.size === "number" ? item.size : 0,
          width: typeof item.width === "number" && item.width > 0
            ? item.width
            : knownDimensions.get(item.sha)?.width,
          height: typeof item.height === "number" && item.height > 0
            ? item.height
            : knownDimensions.get(item.sha)?.height,
        }]
      : []);
  const thumbnailRevisionFor = (repositoryPath: string): string => {
    const folder = repositoryPath.includes("/")
      ? repositoryPath.slice(0, repositoryPath.lastIndexOf("/") + 1)
      : "";
    const relevant = blobs
      .filter((blob) =>
        folder
          ? blob.path.startsWith(folder) || !blob.path.includes("/")
          : !blob.path.includes("/"),
      )
      // Codepoint order, not locale order: the estimate generator
      // computes the same fingerprint in Node, and locale collation
      // (å/ä/ö) differs between environments.
      .sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
      .map((blob) => `${blob.path}:${blob.sha}`);
    return `tree:${relevant.join("|")}`;
  };
  const previewFor = (repositoryPath: string) => {
    const folder = repositoryPath.includes("/")
      ? repositoryPath.slice(0, repositoryPath.lastIndexOf("/") + 1)
      : "";
    const inFolder = blobs.filter((blob) =>
      folder ? blob.path.startsWith(folder) : !blob.path.includes("/"),
    );
    const relative = (path: string) =>
      prefix && path.startsWith(prefix) ? path.slice(prefix.length) : path;
    const imageRank = (path: string) =>
      (/\.webp$/i.test(path) ? 0 : /collage/i.test(path) ? 1 : 2);
    const sortedImages = inFolder
      .filter((blob) => /\.(jpe?g|png|webp)$/i.test(blob.path) && blob.size > 0)
      .sort((a, b) =>
        imageRank(a.path) - imageRank(b.path) || a.size - b.size ||
        (a.path < b.path ? -1 : 1));
    // Closest to the card's 16/9 frame leads; the rest keep size order.
    const previewImages = orderPreviewImages(sortedImages)
      .slice(0, 8)
      .map((blob) => ({ path: relative(blob.path), size: blob.size, sha: blob.sha }));
    // Repository STLs are often tens of MB; only a small one is
    // cheaper than compiling the model.
    const previewMesh = inFolder
      .filter((blob) => /\.stl$/i.test(blob.path) && blob.size > 0 && blob.size <= 5_000_000)
      .sort((a, b) => a.size - b.size || (a.path < b.path ? -1 : 1))
      .slice(0, 1)
      .map((blob) => ({ path: relative(blob.path), size: blob.size, sha: blob.sha }))[0];
    return {
      previewImages: previewImages.length ? previewImages : undefined,
      previewMesh: previewImages.length ? undefined : previewMesh,
    };
  };
  return tree
    .flatMap((entry) => {
      if (
        entry.type !== "blob" ||
        typeof entry.path !== "string" ||
        !/\.scad$/i.test(entry.path)
      ) {
        return [];
      }
      const repositoryPath = entry.path.replace(/\\/g, "/");
      if (prefix && !repositoryPath.startsWith(prefix)) return [];
      const path = prefix
        ? repositoryPath.slice(prefix.length)
        : repositoryPath;
      if (!path || path.split("/").some((segment) => segment === ".."))
        return [];
      const parts = path.split("/");
      const filename = parts.at(-1) ?? path;
      const title = filename
        .replace(/\.scad$/i, "")
        .replace(/[_-]+/g, " ")
        .trim();
      const folder = parts.length > 1 ? parts.slice(0, -1).join(" / ") : "";
      const preset = chooseSiblingCustomizerJson(jsonFiles, repositoryPath, githubScadPaths);
      return [
        {
          repositoryId: source.id,
          path,
          name: title || filename,
          category: [source.label, folder].filter(Boolean).join(" / "),
          size: typeof entry.size === "number" ? entry.size : 0,
          sha: typeof entry.sha === "string" ? entry.sha : "",
          url: modelRepositoryTreeUrl(source, path),
          // Store paths relative to the configured library root, just like SCAD.
          presetPath: preset ? (prefix ? preset.path.slice(prefix.length) : preset.path) : undefined,
          presetSha: preset?.sha,
          presetSize: preset?.size,
          thumbnailRevision: thumbnailRevisionFor(repositoryPath),
          ...previewFor(repositoryPath),
        },
      ];
    })
    .sort(
      (left, right) =>
        left.category.localeCompare(right.category) ||
        left.name.localeCompare(right.name),
    );
}

export type CatalogSnapshot = {
  /** When the snapshot was generated, as epoch milliseconds. */
  generatedAt: number;
  models: BuiltInModel[];
};

const MAX_SNAPSHOT_ENTRIES = 5000;

/**
 * Validate the bundled snapshot (src/lib/catalogSnapshot.json, regenerated
 * with `npm run snapshot:catalog`) and build one repository's models from
 * it. Returns null when the snapshot is missing, malformed or has no
 * models for the repository, so callers can surface the original error
 * instead of an empty gallery pretending to be a fallback.
 */
export function parseCatalogSnapshot(
  raw: unknown,
  source: ModelRepositoryConfig,
): CatalogSnapshot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const snapshot = raw as Record<string, unknown>;
  const generatedAt =
    typeof snapshot.generatedAt === "string"
      ? Date.parse(snapshot.generatedAt)
      : Number.NaN;
  if (!Number.isFinite(generatedAt)) return null;
  const repositories = snapshot.repositories;
  if (!repositories || typeof repositories !== "object" || Array.isArray(repositories)) {
    return null;
  }
  const repository = (repositories as Record<string, unknown>)[source.id];
  if (!repository || typeof repository !== "object" || Array.isArray(repository)) {
    return null;
  }
  const entries = (repository as Record<string, unknown>).entries;
  if (!Array.isArray(entries) || entries.length === 0 ||
    entries.length > MAX_SNAPSHOT_ENTRIES) {
    return null;
  }
  const tree: CatalogTreeEntry[] = [];
  for (const entry of entries) {
    if (!Array.isArray(entry) || (entry.length !== 3 && entry.length !== 5)) return null;
    const [path, size, sha, width, height] = entry as unknown[];
    if (
      typeof path !== "string" || !path || path.startsWith("/") ||
      path.split("/").some((segment) => segment === ".." || segment === "") ||
      typeof size !== "number" || !Number.isSafeInteger(size) || size < 0 ||
      typeof sha !== "string" || !/^[a-f0-9]{40}$/i.test(sha) ||
      (entry.length === 5 &&
        (typeof width !== "number" || !Number.isSafeInteger(width) || width <= 0 ||
          typeof height !== "number" || !Number.isSafeInteger(height) || height <= 0))
    ) {
      return null;
    }
    tree.push({
      path,
      type: "blob",
      size,
      sha,
      ...(entry.length === 5 ? { width, height } : {}),
    });
  }
  const models = buildBuiltInModels(source, tree);
  if (models.length === 0) return null;
  return { generatedAt, models };
}

/** The bundled snapshot for one repository, if it is usable. */
export function getCatalogSnapshot(
  source: ModelRepositoryConfig,
): CatalogSnapshot | null {
  return parseCatalogSnapshot(catalogSnapshot, source);
}

/** Raw URLs for a model's repository preview images, best first. */
export function previewImageUrls(model: BuiltInModel): string[] {
  if (!model.previewImages?.length) return [];
  const source = getModelRepository(model.repositoryId);
  return model.previewImages.map((image) =>
    modelRepositoryRawUrl(source, image.path),
  );
}
