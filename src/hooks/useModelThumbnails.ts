import { useCallback, useEffect, useRef, useState } from "react";
import type { buildBuiltInGalleryCards } from "@/lib/builtInGalleryGroups";
import type { ThumbnailStatus } from "@/lib/galleryThumbnail";
import type { useOpenSCAD } from "@/hooks/useOpenSCAD";
import {
  builtInModelRecordId,
  getCachedModelThumbnail,
  loadBuiltInProject,
  saveCachedModelThumbnail,
  type BuiltInModel,
  type LocalModelRecord,
} from "@/services/localModelLibrary";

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

/**
 * Gallery thumbnail rendering, caching and visibility-triggered loading.
 * Extracted from ModelGalleryView; behaviour is unchanged.
 */
export function useModelThumbnails({
  localModels,
  builtIns,
  builtInGalleryCards,
  previewProjectColored,
  writeFile,
}: {
  localModels: LocalModelRecord[];
  builtIns: BuiltInModel[];
  builtInGalleryCards: ReturnType<typeof buildBuiltInGalleryCards>;
  previewProjectColored: ReturnType<typeof useOpenSCAD>["previewProjectColored"];
  writeFile: ReturnType<typeof useOpenSCAD>["writeFile"];
}) {
  const [thumbnails, setThumbnails] = useState<
    Record<string, { revision: string; url: string }>
  >({});
  // Cards without a rendered preview say whether one is on its way or
  // could not be rendered, instead of showing a bare generic cube.
  const [thumbnailStatus, setThumbnailStatus] = useState<
    Record<string, ThumbnailStatus>
  >({});
  const thumbnailUrlsRef = useRef(new Map<string, string>());
  const thumbnailInFlightRef = useRef(new Set<string>());
  const thumbnailQueueRef = useRef<Promise<void>>(Promise.resolve());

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
      let render: Awaited<ReturnType<typeof previewProjectColored>>;
      try {
        render = await previewProjectColored(record.project);
      } catch (error) {
        // Heavy models can fail the colored compile (output limit,
        // timeout) while a plain STL compile still succeeds; a real
        // single-color preview beats no preview. Only if the STL retry
        // also fails is the thumbnail honestly unavailable.
        console.warn(
          `[Model gallery] Colored preview failed for ${record.name}; retrying as STL:`,
          error,
        );
        render = await previewProjectColored(record.project, {
          includeColorData: false,
        });
      }
      const { stl, off } = render;
      const { generatePreview, generateColoredPreview } = await import("@/utils/meshUtils");
      if (off) {
        try {
          const colorData = await generateColoredPreview(off, 0x00a6ff, 512);
          if (colorData) return dataUrlToBlob(colorData);
        } catch (error) {
          console.warn(
            `[Model gallery] Could not render colored preview for ${record.name}; using STL instead:`,
            error,
          );
        }
      }
      return dataUrlToBlob(await generatePreview(stl, "stl", 512));
    },
    [previewProjectColored, writeFile],
  );

  const ensureModelThumbnail = useCallback(
    async (
      record: LocalModelRecord,
      revision: string,
      displayRevision = revision,
    ) => {
      const cacheKey = `${record.id}:${revision}`;
      if (thumbnailInFlightRef.current.has(cacheKey)) return;
      thumbnailInFlightRef.current.add(cacheKey);
      setThumbnailStatus((current) => ({ ...current, [record.id]: "loading" }));
      try {
        let cached: Blob | undefined;
        try {
          cached = await getCachedModelThumbnail(record.id, revision);
        } catch (error) {
          console.warn(
            `[Model gallery] Could not read cached thumbnail for ${record.name}; rendering a fresh one:`,
            error,
          );
        }
        let blob = cached;
        if (!blob) {
          const renderJob = thumbnailQueueRef.current.then(() =>
            createModelThumbnail(record),
          );
          thumbnailQueueRef.current = renderJob.then(
            () => undefined,
            () => undefined,
          );
          blob = await renderJob;
          try {
            await saveCachedModelThumbnail(record.id, revision, blob);
          } catch (error) {
            console.warn(
              `[Model gallery] Could not cache thumbnail for ${record.name}:`,
              error,
            );
          }
        }
        const url = URL.createObjectURL(blob);
        const previousUrl = thumbnailUrlsRef.current.get(record.id);
        if (previousUrl) URL.revokeObjectURL(previousUrl);
        thumbnailUrlsRef.current.set(record.id, url);
        setThumbnails((current) => ({
          ...current,
          [record.id]: { revision: displayRevision, url },
        }));
        setThumbnailStatus((current) => {
          const next = { ...current };
          delete next[record.id];
          return next;
        });
      } catch (error) {
        console.warn(`[Model gallery] Could not render ${record.name}:`, error);
        setThumbnailStatus((current) => ({ ...current, [record.id]: "failed" }));
      } finally {
        thumbnailInFlightRef.current.delete(cacheKey);
      }
    },
    [createModelThumbnail],
  );

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = (entry.target as HTMLElement).dataset.galleryModelId;
          if (!id) continue;
          observer.unobserve(entry.target);
          const uploaded = localModels.find((model) => model.id === id);
          if (uploaded) {
            void getModelRevision(uploaded)
              .then((revision) =>
                ensureModelThumbnail(uploaded, revision, uploaded.updatedAt),
              )
              .catch((error: unknown) => {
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
          if (builtIn) {
            void loadBuiltInProject(builtIn)
              .then(async ({ project, assetBlobs }) => {
                const record: LocalModelRecord = {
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
                const revision = await getModelRevision(record);
                await ensureModelThumbnail(record, revision, builtIn.sha);
              })
              .catch((error: unknown) => {
                console.warn(
                  `[Model gallery] Could not load ${builtIn.name} for its thumbnail:`,
                  error,
                );
                setThumbnailStatus((current) => ({ ...current, [id]: "failed" }));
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
  }, [builtIns, builtInGalleryCards, ensureModelThumbnail, getModelRevision, localModels]);

  useEffect(
    () => () => {
      for (const url of thumbnailUrlsRef.current.values())
        URL.revokeObjectURL(url);
      thumbnailUrlsRef.current.clear();
    },
    [],
  );

  return { thumbnails, thumbnailStatus };
}
