import { useCallback, useEffect, useMemo, useState } from "react";
import { buildBuiltInGalleryCards } from "@/lib/builtInGalleryGroups";
import { useToast } from "@/hooks/use-toast";
import {
  BUILT_IN_MODELS_REFRESH_INTERVAL_MS,
  getBuiltInCatalog,
  getLocalModels,
  type BuiltInCatalogResult,
  type BuiltInModel,
  type LocalModelRecord,
} from "@/services/localModelLibrary";

/**
 * A catalog served from the local cache is shown immediately, then
 * revalidated in the background once it is a few minutes old, so a
 * normal page reload picks up repository updates without waiting for
 * the 24-hour cache to expire or pressing Reload. The short grace
 * period keeps rapid reloads from burning the unauthenticated GitHub
 * API quota; the Reload button always forces a fresh fetch.
 */
export const CATALOG_REVALIDATE_AFTER_MS = 5 * 60 * 1000;

export function shouldRevalidateCatalog(
  result: Pick<BuiltInCatalogResult, "fromCache" | "updatedAt">,
  now: number,
): boolean {
  return (
    result.fromCache && now - result.updatedAt >= CATALOG_REVALIDATE_AFTER_MS
  );
}

/** Built-in models matching the gallery search and library filter. */
export function filterBuiltIns(
  builtIns: BuiltInModel[],
  search: string,
  repositoryFilter: string,
): BuiltInModel[] {
  const needle = search.trim().toLocaleLowerCase();
  return builtIns.filter((model) =>
    (repositoryFilter === "all" || model.repositoryId === repositoryFilter) &&
    (!needle || `${model.name} ${model.category} ${model.path}`
      .toLocaleLowerCase().includes(needle)),
  );
}

/** Uploaded models matching the gallery search and library filter. */
export function filterUploads(
  localModels: LocalModelRecord[],
  search: string,
  repositoryFilter: string,
): LocalModelRecord[] {
  // Choosing a specific curated library excludes local browser uploads.
  if (repositoryFilter !== "all" && repositoryFilter !== "uploads") return [];
  const needle = search.trim().toLocaleLowerCase();
  if (!needle) return localModels;
  return localModels.filter((model) =>
    `${model.name} ${model.project.entrypointPath}`
      .toLocaleLowerCase()
      .includes(needle),
  );
}

/**
 * Gallery catalog: built-in models, local uploads, loading state and the
 * search/library filters over both lists.
 * Extracted from ModelGalleryView; behaviour is unchanged.
 */
export function useModelCatalog({
  onError,
}: {
  onError: (message: string | null) => void;
}) {
  const { toast } = useToast();
  const [builtIns, setBuiltIns] = useState<BuiltInModel[]>([]);
  const [builtInsUpdatedAt, setBuiltInsUpdatedAt] = useState<number | null>(
    null,
  );
  const [isBuiltInCache, setIsBuiltInCache] = useState(false);
  const [isBuiltInSnapshot, setIsBuiltInSnapshot] = useState(false);
  const [localModels, setLocalModels] = useState<LocalModelRecord[]>([]);
  const [isLoadingGallery, setIsLoadingGallery] = useState(true);
  const [isReloading, setIsReloading] = useState(false);
  const [search, setSearch] = useState("");
  const [repositoryFilter, setRepositoryFilter] = useState("all");

  const refreshLocalModels = useCallback(async () => {
    setLocalModels(await getLocalModels());
  }, []);

  const reloadBuiltIns = useCallback(
    async (
      force = false,
      options: { background?: boolean } = {},
    ): Promise<BuiltInCatalogResult | null> => {
      if (!options.background) {
        setIsReloading(true);
        onError(null);
      }
      try {
        const result = await getBuiltInCatalog(force);
        setBuiltIns(result.models);
        setBuiltInsUpdatedAt(result.updatedAt);
        setIsBuiltInCache(result.fromCache);
        setIsBuiltInSnapshot(result.fromSnapshot);
        return result;
      } catch (error) {
        // A background revalidation that fails keeps the catalog that
        // is already on screen; only foreground loads report errors.
        if (!options.background) {
          const message =
            error instanceof Error
              ? error.message
              : "Could not load built-in models.";
          onError(message);
          toast({
            title: "Built-in models could not be loaded",
            description: message,
            variant: "destructive",
          });
        }
        return null;
      } finally {
        if (!options.background) setIsReloading(false);
        setIsLoadingGallery(false);
      }
    },
    [onError, toast],
  );

  useEffect(() => {
    void Promise.all([
      reloadBuiltIns().then((result) => {
        if (result && shouldRevalidateCatalog(result, Date.now())) {
          void reloadBuiltIns(true, { background: true });
        }
      }),
      refreshLocalModels(),
    ]).catch(
      (error: unknown) => {
        const message =
          error instanceof Error
            ? error.message
            : "Could not load the local model gallery.";
        onError(message);
        setIsLoadingGallery(false);
      },
    );
    const refreshTimer = window.setInterval(() => {
      void reloadBuiltIns();
    }, BUILT_IN_MODELS_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(refreshTimer);
  }, [onError, refreshLocalModels, reloadBuiltIns]);

  const filteredBuiltIns = useMemo(
    () => filterBuiltIns(builtIns, search, repositoryFilter),
    [builtIns, search, repositoryFilter],
  );
  const builtInGalleryCards = useMemo(
    () => buildBuiltInGalleryCards(filteredBuiltIns, search),
    [filteredBuiltIns, search],
  );
  const filteredUploads = useMemo(
    () => filterUploads(localModels, search, repositoryFilter),
    [localModels, search, repositoryFilter],
  );

  /** Forget both lists, e.g. after all local viewer data was cleared. */
  const clearCatalog = useCallback(() => {
    setLocalModels([]);
    setBuiltIns([]);
    setBuiltInsUpdatedAt(null);
    setIsBuiltInCache(false);
    setIsBuiltInSnapshot(false);
  }, []);

  const removeLocalModel = useCallback((id: string) => {
    setLocalModels((models) => models.filter((model) => model.id !== id));
  }, []);

  return {
    builtIns,
    builtInsUpdatedAt,
    isBuiltInCache,
    isBuiltInSnapshot,
    localModels,
    isLoadingGallery,
    isReloading,
    search,
    setSearch,
    repositoryFilter,
    setRepositoryFilter,
    refreshLocalModels,
    reloadBuiltIns,
    filteredBuiltIns,
    builtInGalleryCards,
    filteredUploads,
    clearCatalog,
    removeLocalModel,
  };
}
