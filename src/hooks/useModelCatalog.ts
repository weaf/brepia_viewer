import { useCallback, useEffect, useMemo, useState } from "react";
import { buildBuiltInGalleryCards } from "@/lib/builtInGalleryGroups";
import { isBetaOrExperimental, modelCategoryLabel, modelSearchScore } from "@/lib/modelDisplay";
import { useToast } from "@/hooks/use-toast";
import {
  BUILT_IN_MODELS_REFRESH_INTERVAL_MS,
  getBuiltInCatalog,
  getLocalModels,
  type BuiltInCatalogResult,
  type BuiltInModel,
  type LocalModelRecord,
} from "@/services/localModelLibrary";

/** Coalesce a gallery click with a just-completed network request.
 * Never use a previous page's timestamp to skip the initial check. */
export function shouldRevalidateCatalog(updatedAt: number | null, now: number): boolean {
  return updatedAt === null || updatedAt > now || now - updatedAt >= 2000;
}

/** Built-in models matching the gallery search and library filter. */
export function filterBuiltIns(
  builtIns: BuiltInModel[],
  search: string,
  repositoryFilter: string,
  categoryFilter = "all",
  showBeta = false,
): BuiltInModel[] {
  const scored = builtIns
    .filter((model) =>
      (repositoryFilter === "all" || model.repositoryId === repositoryFilter) &&
      (categoryFilter === "all" || modelCategoryLabel(model.category) === categoryFilter) &&
      (showBeta || search.trim() !== "" || !isBetaOrExperimental(model)),
    )
    .map((model) => ({ model, score: modelSearchScore(model, search) }))
    .filter(({ score }) => score >= 0);
  if (search.trim()) scored.sort((a, b) => b.score - a.score);
  return scored.map(({ model }) => model);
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
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [showBeta, setShowBeta] = useState(false);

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
      // Resolve deep links only after this check, including on a warm cache.
      reloadBuiltIns(true),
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
      void reloadBuiltIns(true, { background: true });
    }, BUILT_IN_MODELS_REFRESH_INTERVAL_MS);
    // A user returning from GitHub can be looking at an already open gallery.
    // Refresh its listing without replacing an active editor or unsaved work.
    let lastCheck = Date.now();
    const recheck = (event: Event) => {
      if (document.visibilityState === "visible" &&
          (event.type === "online" || Date.now() - lastCheck > 15_000)) {
        lastCheck = Date.now();
        void reloadBuiltIns(true, { background: true });
      }
    };
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("online", recheck);
    return () => {
      window.clearInterval(refreshTimer);
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("online", recheck);
    };
  }, [onError, refreshLocalModels, reloadBuiltIns]);

  const resolveBuiltIn = async (entry: BuiltInModel) => {
    if (!shouldRevalidateCatalog(builtInsUpdatedAt, Date.now())) return entry;
    const fresh = await reloadBuiltIns(true, { background: true });
    return fresh?.models.find((model) =>
      model.repositoryId === entry.repositoryId && model.path === entry.path) ?? entry;
  };

  const categories = useMemo(
    () => [...new Set(builtIns.map((model) => modelCategoryLabel(model.category)))].sort(),
    [builtIns],
  );
  const filteredBuiltIns = useMemo(
    () => filterBuiltIns(builtIns, search, repositoryFilter, categoryFilter, showBeta),
    [builtIns, search, repositoryFilter, categoryFilter, showBeta],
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
    categoryFilter,
    setCategoryFilter,
    showBeta,
    setShowBeta,
    categories,
    refreshLocalModels,
    reloadBuiltIns,
    resolveBuiltIn,
    filteredBuiltIns,
    builtInGalleryCards,
    filteredUploads,
    clearCatalog,
    removeLocalModel,
  };
}
