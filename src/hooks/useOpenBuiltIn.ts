import { useEffect, useRef } from "react";
import { refreshEntrySource, refreshVariants } from "@/lib/refreshBuiltIn";
import { useToast } from "@/hooks/use-toast";
import { parseViewerModelLink, type LinkParameterValue } from "@/lib/modelDeepLinks";
import { applyLinkParameters } from "@/lib/applyLinkParameters";
import {
  builtInModelRecordId,
  getStoredModel,
  setLastOpenedLocalModel,
  loadBuiltInProject,
  saveBuiltInWorkingCopy,
  saveLocalModel,
  type BuiltInModel,
  type LocalModelRecord,
} from "@/services/localModelLibrary";
import {
  normalizeOpenScadProject,
  replaceOpenScadProjectFileContent,
} from "@shared/openScadProject";

type Options = {
  builtIns: BuiltInModel[];
  resolveBuiltIn: (entry: BuiltInModel) => Promise<BuiltInModel>;
  isLoadingGallery: boolean;
  isReloading: boolean;
  setActiveRecord: (record: LocalModelRecord | null) => void;
  setErrorMessage: (message: string | null) => void;
  setIsOpeningModel: (opening: boolean) => void;
  setSavedVariantsVisible: (visible: boolean) => void;
};

/**
 * Opening a curated built-in model: creates/refreshes the local working copy
 * (preserving local edits and saved variants), applies shared-link
 * parameters, and handles library deep links once the catalog is ready.
 * Extracted verbatim from ModelGalleryView.
 */
export function useOpenBuiltIn({
  builtIns,
  resolveBuiltIn,
  isLoadingGallery,
  isReloading,
  setActiveRecord,
  setErrorMessage,
  setIsOpeningModel,
  setSavedVariantsVisible,
}: Options) {
  const { toast } = useToast();
  const libraryLinkHandledRef = useRef(false);

  const applySharedParameters = async (
    record: LocalModelRecord,
    values?: Record<string, LinkParameterValue>,
  ): Promise<LocalModelRecord> => {
    if (!values || !Object.keys(values).length) return record;
    const entrypoint = record.project.files.find(
      (file) => file.path === record.project.entrypointPath,
    );
    if (!entrypoint) return record;
    const result = applyLinkParameters(entrypoint.content, values);
    if (result.applied.length) {
      toast({
        title: "Shared parameters applied",
        description:
          result.applied.join(", ") +
          (result.skipped.length ? `. Skipped unknown: ${result.skipped.join(", ")}` : ""),
      });
    } else if (result.skipped.length) {
      toast({
        title: "Shared parameters skipped",
        description: `This model has no matching parameters: ${result.skipped.join(", ")}`,
        variant: "destructive",
      });
    }
    if (result.code === entrypoint.content) return record;
    const next = {
      ...record,
      project: replaceOpenScadProjectFileContent(
        record.project,
        record.project.entrypointPath,
        result.code,
      ),
      updatedAt: new Date().toISOString(),
    };
    await saveLocalModel(next);
    return next;
  };

  const openBuiltIn = async (
    selected: BuiltInModel,
    sharedParameters?: Record<string, LinkParameterValue>,
  ) => {
    setIsOpeningModel(true);
    setErrorMessage(null);
    try {
      const entry = await resolveBuiltIn(selected);
      const id = builtInModelRecordId(entry.path, entry.repositoryId);
      const saved = await getStoredModel(id);
      let record = saved;
      if (
        !saved ||
        saved.origin !== "built-in" ||
        saved.sourceSha !== entry.sha ||
        saved.sourcePresetSha !== entry.presetSha ||
        (entry.treeSha && saved.sourceRevision !== entry.thumbnailRevision)
      ) {
        const loaded = await loadBuiltInProject(entry);
        if (saved?.origin === "built-in" && saved.baseProject) {
          const oldBaseline = new Map(
            saved.baseProject.files.map((file) => [file.path, file.content]),
          );
          const oldWorking = new Map(
            saved.project.files.map((file) => [file.path, file.content]),
          );
          const base = saved.baseProject;
          let keptLocalCode = false;
          const nextFiles = loaded.project.files.map((file) => {
            const local = oldWorking.get(file.path);
            const original = oldBaseline.get(file.path);
            if (local === undefined || local === original) return file;
            const content = file.path === base.entrypointPath
              ? refreshEntrySource(base, local, loaded.project) : local;
            if (content === local && original !== file.content && local !== file.content) {
              keptLocalCode = true;
            }
            return { ...file, content };
          });
          if (keptLocalCode) {
            toast({
              title: "Local source edits kept",
              description: "GitHub changed this model. Local edits prevented an automatic merge.",
            });
          }
          const latestProject = normalizeOpenScadProject({
            ...loaded.project,
            files: nextFiles,
          });
          const variants = refreshVariants(
            saved.baseVariants, saved.savedVariants, loaded.savedVariants,
          );
          record = await saveBuiltInWorkingCopy({
            entry,
            ...loaded,
            project: latestProject,
            baseProject: loaded.project,
            baseVariants: loaded.savedVariants,
            savedVariants: variants,
          });
        } else {
          record = await saveBuiltInWorkingCopy({
            entry,
            ...loaded,
            baseProject: loaded.project,
            baseVariants: loaded.savedVariants,
          });
        }
        if (loaded.presetWarning) {
          toast({ title: "Customizer JSON skipped", description: loaded.presetWarning,
            variant: "destructive" });
        }
      }
      if (!record)
        throw new Error("Could not create a local copy of this model.");
      record = await applySharedParameters(record, sharedParameters);
      setActiveRecord(record);
      if (record.savedVariants && Object.keys(record.savedVariants.parameterSets).length) {
        setSavedVariantsVisible(true);
      }
      void setLastOpenedLocalModel(record.id);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not open the built-in model.";
      setErrorMessage(message);
      toast({
        title: "Could not open model",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsOpeningModel(false);
    }
  };

  // Curated library links wait for the (possibly cached) catalog to load.
  useEffect(() => {
    if (isLoadingGallery || isReloading) return;
    let link: ReturnType<typeof parseViewerModelLink>;
    try { link = parseViewerModelLink(window.location.search); } catch { return; }
    if (!link || link.kind !== "library" || libraryLinkHandledRef.current) return;
    libraryLinkHandledRef.current = true;
    const match = builtIns.find((item) =>
      item.repositoryId === link.repositoryId && item.path === link.path);
    if (!match) {
      setErrorMessage("The linked library model was not found. Check the library ID and file path.");
      return;
    }
    void openBuiltIn(match, link.parameters);
  // The initial catalog is the explicit readiness gate; do not reopen on refresh.
  }, [isLoadingGallery, isReloading, builtIns]);

  return { openBuiltIn, applySharedParameters };
}
