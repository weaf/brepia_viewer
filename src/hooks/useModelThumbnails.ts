import { useCallback, useEffect, useRef, useState } from "react";
import type { buildBuiltInGalleryCards } from "@/lib/builtInGalleryGroups";
import type { ThumbnailStatus } from "@/lib/galleryThumbnail";
import type { useOpenSCAD } from "@/hooks/useOpenSCAD";
import { getModelRepository, modelRepositoryRawUrl } from "@/lib/modelRepositories";
import {
  builtInModelRecordId,
  getAllCachedModelThumbnails,
  getCachedModelThumbnailEntry,
  getCachedThumbnailRevision,
  loadBuiltInProject,
  saveCachedModelThumbnail,
  saveCachedThumbnailRevision,
  type BuiltInModel,
  type LocalModelRecord,
} from "@/services/localModelLibrary";

/**
 * Renderer generation baked into every cache revision. Bump when the
 * image itself changes shape (v2: transparent backdrop so the card
 * surface owns the background and thumbnails follow the theme, 384px
 * WebP at exactly 1x instead of 512px multiplied by devicePixelRatio).
 * Older entries are shown immediately as stale placeholders while the
 * new image renders, so an upgrade never blanks the gallery.
 */
export const THUMBNAIL_RENDERER_REVISION = "thumb-v2-transparent-384";

export function thumbnailCacheRevision(revision: string): string {
  return `${revision}|${THUMBNAIL_RENDERER_REVISION}`;
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const separator = dataUrl.indexOf(",");
  if (separator < 0) throw new Error("Could not decode model preview image.");
  const metadata = dataUrl.slice(0, separator);
  const encoded = dataUrl.slice(separator + 1);
  const mimeType = metadata.match(/^data:([^;,]+)/)?.[1] ?? "image/png";
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mimeType });
}

interface ThumbnailJob {
  id: string;
  sequence: number;
  run: () => Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
}

/**
 * How far a card is from the visible viewport (0 = on screen). The
 * render queue re-sorts by this before every job, so scrolling fast
 * past a row of unrendered cards never leaves the cards actually on
 * screen waiting behind off-screen work queued earlier.
 */
export function thumbnailPriorityDistance(
  rect: { top: number; bottom: number } | undefined,
  viewportHeight: number,
): number {
  if (!rect) return Number.MAX_SAFE_INTEGER;
  if (rect.bottom >= -160 && rect.top <= viewportHeight + 160) return 0;
  return rect.top > viewportHeight
    ? rect.top - viewportHeight
    : -rect.bottom;
}

function cardPriorityDistance(id: string): number {
  const element = document.querySelector<HTMLElement>(
    `[data-gallery-model-id="${CSS.escape(id)}"]`,
  );
  return thumbnailPriorityDistance(
    element?.getBoundingClientRect(),
    window.innerHeight,
  );
}

/**
 * Gallery thumbnail rendering, caching and visibility-triggered loading.
 *
 * Speed shape: cached images are preloaded in one IndexedDB read when
 * the catalog arrives and shown at once (a stale entry is shown while
 * its replacement renders); only a true miss downloads and compiles,
 * through a single-worker queue that always renders the card closest
 * to the viewport next. A finished image is displayed before it is
 * saved, so cache bookkeeping never delays the picture.
 */
export function useModelThumbnails({
  localModels,
  builtIns,
  builtInGalleryCards,
  previewProjectColored,
  writeFile,
  galleryVisible = true,
}: {
  localModels: LocalModelRecord[];
  builtIns: BuiltInModel[];
  builtInGalleryCards: ReturnType<typeof buildBuiltInGalleryCards>;
  previewProjectColored: ReturnType<typeof useOpenSCAD>["previewProjectColored"];
  writeFile: ReturnType<typeof useOpenSCAD>["writeFile"];
  /** False while the editor replaces the gallery in the same view.
   * Returning to the gallery remounts every card element, so the
   * visibility observer must re-run or cards that had not rendered
   * yet are never observed again and stay blank. */
  galleryVisible?: boolean;
}) {
  const [thumbnails, setThumbnails] = useState<
    Record<string, { revision: string; url: string; stale?: boolean }>
  >({});
  // Cards without a rendered preview say whether one is on its way or
  // could not be rendered, instead of showing a bare generic cube.
  const [thumbnailStatus, setThumbnailStatus] = useState<
    Record<string, ThumbnailStatus>
  >({});
  const [retryNonce, setRetryNonce] = useState(0);
  const thumbnailUrlsRef = useRef(new Map<string, string>());
  const thumbnailInFlightRef = useRef(new Set<string>());
  /** Cache revisions already on screen; re-observing a card (search,
   * catalog revalidation) must not re-read and re-decode its image. */
  const thumbnailResolvedRef = useRef(new Map<string, string>());
  const thumbnailPreloadedRef = useRef(new Set<string>());
  const thumbnailQueueRef = useRef<{
    pending: ThumbnailJob[];
    running: boolean;
    sequence: number;
  }>({ pending: [], running: false, sequence: 0 });

  // Revoking the replaced URL immediately can break an <img> that
  // still references it (returning from the editor showed alt text
  // on empty cards); keep it alive briefly like download URLs.
  const revokeLater = useCallback((url: string) => {
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }, []);

  const displayThumbnail = useCallback(
    (id: string, displayRevision: string, blob: Blob, stale = false) => {
      const url = URL.createObjectURL(blob);
      const previousUrl = thumbnailUrlsRef.current.get(id);
      if (previousUrl) revokeLater(previousUrl);
      thumbnailUrlsRef.current.set(id, url);
      setThumbnails((current) => ({
        ...current,
        [id]: { revision: displayRevision, url, stale },
      }));
    },
    [revokeLater],
  );

  const enqueueThumbnailJob = useCallback(
    (id: string, run: () => Promise<void>): Promise<void> => {
      const queue = thumbnailQueueRef.current;
      return new Promise<void>((resolve, reject) => {
        queue.pending.push({
          id,
          sequence: queue.sequence++,
          run,
          resolve,
          reject,
        });
        if (queue.running) return;
        queue.running = true;
        void (async () => {
          try {
            while (queue.pending.length > 0) {
              queue.pending.sort(
                (left, right) =>
                  cardPriorityDistance(left.id) -
                    cardPriorityDistance(right.id) ||
                  left.sequence - right.sequence,
              );
              const job = queue.pending.shift()!;
              try {
                await job.run();
                job.resolve();
              } catch (error) {
                job.reject(error);
              }
            }
          } finally {
            queue.running = false;
          }
        })();
      });
    },
    [],
  );

  const getModelRevision = useCallback(
    async (record: LocalModelRecord): Promise<string> => {
      const assetDigests = await Promise.all(
        Object.entries(record.assetBlobs)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(async ([path, blob]) => {
            const digest = await crypto.subtle.digest(
              "SHA-256",
              await blob.arrayBuffer(),
            );
            return [
              path,
              Array.from(new Uint8Array(digest), (byte) =>
                byte.toString(16).padStart(2, "0"),
              ).join(""),
            ];
          }),
      );
      const source = JSON.stringify({
        entrypointPath: record.project.entrypointPath,
        files: [...record.project.files]
          .sort((left, right) => left.path.localeCompare(right.path))
          .map(({ path, content }) => [path, content]),
        assets: assetDigests,
      });
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(source),
      );
      return Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
    },
    [],
  );

  const createModelThumbnail = useCallback(
    async (record: LocalModelRecord): Promise<Blob> => {
      for (const asset of record.project.assets ?? []) {
        const blob = record.assetBlobs[asset.path];
        if (!blob) throw new Error(`Missing local model asset: ${asset.path}`);
        await writeFile(asset.path, blob);
      }
      const { generatePreview, generateColoredPreview } =
        await import("@/utils/meshUtils");
      try {
        // OFF alone carries the colors; the companion STL a normal
        // preview also produces is dead weight for a card. Heavy
        // models may retry with their own fast preview geometry.
        const { off } = await previewProjectColored(record.project, {
          offOnly: true,
          allowFastPreviewFallback: true,
        });
        if (off) {
          const colorData = await generateColoredPreview(off, 0x00a6ff, 384);
          if (colorData) return dataUrlToBlob(colorData);
        }
        throw new Error("Colored preview produced no usable mesh.");
      } catch (error) {
        // Heavy models can fail the colored compile (output limit,
        // timeout) while a plain STL compile still succeeds; a real
        // single-color preview beats no preview. Only if the STL retry
        // also fails is the thumbnail honestly unavailable.
        console.warn(
          `[Model gallery] Colored preview failed for ${record.name}; retrying as STL:`,
          error,
        );
        const { stl } = await previewProjectColored(record.project, {
          includeColorData: false,
          allowFastPreviewFallback: true,
        });
        if (!stl) throw new Error("STL preview produced no mesh.", { cause: error });
        return dataUrlToBlob(await generatePreview(stl, "stl", 384));
      }
    },
    [previewProjectColored, writeFile],
  );

  /**
   * Show the locally cached thumbnail for this exact revision when one
   * exists; a stale entry (older model revision or renderer) is shown
   * immediately while the current one renders. Only on a miss is the
   * model loaded and compiled, once, through the priority queue.
   */
  const ensureModelThumbnail = useCallback(
    async (input: {
      id: string;
      name: string;
      revision: string;
      displayRevision: string;
      loadRecord: () => Promise<LocalModelRecord>;
      /** Cheaper blob source (repository STL render) when present. */
      createBlob?: () => Promise<Blob>;
    }) => {
      const { id, name, revision, displayRevision, loadRecord, createBlob } = input;
      const cacheRevision = thumbnailCacheRevision(revision);
      const cacheKey = `${id}:${cacheRevision}`;
      if (thumbnailResolvedRef.current.get(id) === cacheRevision) return;
      if (thumbnailInFlightRef.current.has(cacheKey)) return;
      thumbnailInFlightRef.current.add(cacheKey);
      let showingStale = false;
      try {
        let cached;
        try {
          cached = await getCachedModelThumbnailEntry(id);
        } catch (error) {
          console.warn(
            `[Model gallery] Could not read cached thumbnail for ${name}; rendering a fresh one:`,
            error,
          );
        }
        if (cached?.revision === cacheRevision) {
          displayThumbnail(id, displayRevision, cached.blob);
          thumbnailResolvedRef.current.set(id, cacheRevision);
          setThumbnailStatus((current) => {
            const next = { ...current };
            delete next[id];
            return next;
          });
          return;
        }
        if (cached) {
          displayThumbnail(id, displayRevision, cached.blob, true);
          showingStale = true;
        }
        setThumbnailStatus((current) => ({ ...current, [id]: "loading" }));
        await enqueueThumbnailJob(id, async () => {
          const blob = createBlob
            ? await createBlob()
            : await createModelThumbnail(await loadRecord());
          displayThumbnail(id, displayRevision, blob);
          thumbnailResolvedRef.current.set(id, cacheRevision);
          // Save after display, in the background: IndexedDB
          // bookkeeping must never delay the picture.
          void saveCachedModelThumbnail(id, cacheRevision, blob).catch(
            (error: unknown) => {
              console.warn(
                `[Model gallery] Could not cache thumbnail for ${name}:`,
                error,
              );
            },
          );
        });
        setThumbnailStatus((current) => {
          const next = { ...current };
          delete next[id];
          return next;
        });
      } catch (error) {
        console.warn(`[Model gallery] Could not render ${name}:`, error);
        // A stale image stays on screen; only a card with nothing to
        // show reports the failure.
        if (!showingStale) {
          setThumbnailStatus((current) => ({ ...current, [id]: "failed" }));
        } else {
          setThumbnailStatus((current) => {
            const next = { ...current };
            delete next[id];
            return next;
          });
        }
      } finally {
        thumbnailInFlightRef.current.delete(cacheKey);
      }
    },
    [createModelThumbnail, displayThumbnail, enqueueThumbnailJob],
  );

  /**
   * Preload every cached thumbnail in one read as soon as the catalog
   * is known, so scrolling to a card never waits on IndexedDB. Exact
   * revisions are done; stale ones display now and re-render when the
   * card is actually seen.
   */
  useEffect(() => {
    if (builtIns.length === 0 && localModels.length === 0) return;
    let cancelled = false;
    void getAllCachedModelThumbnails()
      .then((cached) => {
        if (cancelled || cached.size === 0) return;
        const updates: Record<string, { revision: string; url: string; stale?: boolean }> = {};
        const show = (id: string, revision: string, displayRevision: string) => {
          const entry = cached.get(id);
          if (!entry) return;
          const cacheRevision = thumbnailCacheRevision(revision);
          if (thumbnailResolvedRef.current.get(id) === cacheRevision) return;
          const preloadKey = `${id}:${entry.revision}`;
          if (thumbnailPreloadedRef.current.has(preloadKey)) return;
          thumbnailPreloadedRef.current.add(preloadKey);
          const url = URL.createObjectURL(entry.blob);
          const previousUrl = thumbnailUrlsRef.current.get(id);
          if (previousUrl) revokeLater(previousUrl);
          thumbnailUrlsRef.current.set(id, url);
          updates[id] = { revision: displayRevision, url, stale: entry.revision !== cacheRevision };
          if (entry.revision === cacheRevision) {
            thumbnailResolvedRef.current.set(id, cacheRevision);
          }
        };
        for (const builtIn of builtIns) {
          const revision = builtIn.thumbnailRevision ?? builtIn.sha;
          show(
            builtInModelRecordId(builtIn.path, builtIn.repositoryId),
            revision,
            revision,
          );
        }
        // Local models are keyed by content revision, which the
        // preload does not know; show whatever is stored under the
        // current updatedAt stamp and let the visibility path verify
        // exactness before deciding to re-render.
        for (const local of localModels) {
          const entry = cached.get(local.id);
          if (!entry || thumbnailUrlsRef.current.has(local.id)) continue;
          const url = URL.createObjectURL(entry.blob);
          thumbnailUrlsRef.current.set(local.id, url);
          updates[local.id] = {
            revision: local.updatedAt,
            url,
            stale: !entry.revision.endsWith(THUMBNAIL_RENDERER_REVISION),
          };
        }
        if (Object.keys(updates).length > 0) {
          setThumbnails((current) => ({ ...current, ...updates }));
        }
      })
      .catch(() => {
        // Preload is an optimization; the visibility path still works.
      });
    return () => {
      cancelled = true;
    };
  }, [builtIns, localModels, revokeLater]);

  useEffect(() => {
    if (!galleryVisible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = (entry.target as HTMLElement).dataset.galleryModelId;
          if (!id) continue;
          observer.unobserve(entry.target);
          const uploaded = localModels.find((model) => model.id === id);
          if (uploaded) {
            void (async () => {
              // Reuse the remembered content revision while the record
              // is untouched; re-hash only after an actual change.
              let revision = await getCachedThumbnailRevision(
                uploaded.id,
                uploaded.updatedAt,
              ).catch(() => undefined);
              if (!revision) {
                revision = await getModelRevision(uploaded);
                await saveCachedThumbnailRevision(
                  uploaded.id,
                  uploaded.updatedAt,
                  revision,
                ).catch(() => undefined);
              }
              await ensureModelThumbnail({
                id: uploaded.id,
                name: uploaded.name,
                revision,
                displayRevision: uploaded.updatedAt,
                loadRecord: async () => uploaded,
              });
            })().catch((error: unknown) => {
              console.warn(
                `[Model gallery] Could not fingerprint ${uploaded.name}:`,
                error,
              );
            });
            continue;
          }
          const builtIn = builtIns.find(
            (model) =>
              builtInModelRecordId(model.path, model.repositoryId) === id,
          );
          if (builtIn && builtIn.previewImages?.length) {
            // Repository photos are the card preview (carousel);
            // compiling a thumbnail would only be slower and worse.
            continue;
          }
          if (builtIn) {
            // The catalog fingerprint (blob SHAs of the model folder)
            // decides cache validity up front: a hit never downloads
            // the model, a changed model gets a new revision and is
            // re-rendered once. Catalogs cached by older app versions
            // lack the fingerprint and fall back to the entry SHA.
            const revision = builtIn.thumbnailRevision ?? builtIn.sha;
            void ensureModelThumbnail({
              id,
              name: builtIn.name,
              revision,
              displayRevision: revision,
              createBlob: builtIn.previewMesh
                ? async () => {
                    // Small repository STL: download and render the
                    // mesh directly instead of compiling OpenSCAD.
                    const url = modelRepositoryRawUrl(
                      getModelRepository(builtIn.repositoryId),
                      builtIn.previewMesh!.path,
                    );
                    const response = await fetch(url);
                    if (!response.ok) {
                      throw new Error(`Could not fetch preview mesh (${response.status}).`);
                    }
                    const { generatePreview } = await import("@/utils/meshUtils");
                    return dataUrlToBlob(
                      await generatePreview(await response.blob(), "stl", 384),
                    );
                  }
                : undefined,
              loadRecord: async () => {
                // Thumbnails do not need the Customizer preset file.
                const { project, assetBlobs } = await loadBuiltInProject(
                  builtIn,
                  { includePreset: false },
                );
                return {
                  id,
                  name: builtIn.name,
                  origin: "built-in",
                  project,
                  assetBlobs,
                  updatedAt: builtIn.sha,
                  sourcePath: builtIn.path,
                  sourceRepositoryId: builtIn.repositoryId,
                  sourceSha: builtIn.sha,
                };
              },
            });
          }
        }
      },
      { rootMargin: "160px" },
    );
    document
      .querySelectorAll<HTMLElement>("[data-gallery-model-id]")
      .forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [builtIns, builtInGalleryCards, ensureModelThumbnail, getModelRevision, localModels, galleryVisible, retryNonce]);

  useEffect(
    () => () => {
      for (const url of thumbnailUrlsRef.current.values())
        URL.revokeObjectURL(url);
      thumbnailUrlsRef.current.clear();
    },
    [],
  );

  /** A broken <img> (revoked/expired object URL) must not stay on
   * the card: drop the entry so the placeholder shows and the
   * visibility path renders/loads it again. */
  const invalidateThumbnail = useCallback((id: string) => {
    thumbnailResolvedRef.current.delete(id);
    for (const key of [...thumbnailPreloadedRef.current]) {
      if (key.startsWith(`${id}:`)) thumbnailPreloadedRef.current.delete(key);
    }
    const url = thumbnailUrlsRef.current.get(id);
    if (url) revokeLater(url);
    thumbnailUrlsRef.current.delete(id);
    setThumbnails((current) => {
      if (!(id in current)) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
    setThumbnailStatus((current) => ({ ...current, [id]: "loading" }));
    setRetryNonce((n) => n + 1);
  }, [revokeLater]);

  return { thumbnails, thumbnailStatus, invalidateThumbnail };
}
