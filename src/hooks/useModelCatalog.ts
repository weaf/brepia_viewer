import { useCallback, useEffect, useMemo, useState } from "react";
import { buildBuiltInGalleryCards } from "@/lib/builtInGalleryGroups";
import { useToast } from "@/hooks/use-toast";
import {
  BUILT_IN_MODELS_REFRESH_INTERVAL_MS,
  getBuiltInCatalog,
  getLocalModels,
  type BuiltInModel,
  type LocalModelRecord,
} from "@/services/localModelLibrary";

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
    async (force = false) => {
      setIsReloading(true);
      onError(null);
      try {
        const result = await getBuiltInCatalog(force);
        setBuiltIns(result.models);
        setBuiltInsUpdatedAt(result.updatedAt);
        setIsBuiltInCache(result.fromCache);
        setIsBuiltInSnapshot(result.fromSnapshot);
      } catch (error) {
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
      } finally {
        setIsReloading(false);
        setIsLoadingGallery(false);
      }
    },
    [onError, toast],
  );

  useEffect(() => {
    void Promise.all([reloadBuiltIns(), refreshLocalModels()]).catch(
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
