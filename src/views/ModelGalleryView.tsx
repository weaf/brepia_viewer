import { ActivityIndicator } from "@/components/brand";
import { RepositoryLink } from "@/components/RepositoryLink";
import { BuiltInFolderCard } from "@/components/gallery/BuiltInFolderCard";
import { buildBuiltInGalleryCards } from "@/lib/builtInGalleryGroups";
import { ExperimentalMenu } from "@/components/ExperimentalMenu";
import { OPENSCAD_DEFAULT_OUTPUT_LIMIT_MIB, type OpenScadOutputLimitMiB } from "@/lib/openScadLimits";
import { createChain } from "@/lib/chainGenerator/chainGenerator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ParameterInput } from "@/components/parameter/ParameterInput";
import { SavedVariantsPanel } from "@/components/parameter/SavedVariantsPanel";
import { createSavedVariantActions } from "@/lib/savedVariantActions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { matchesU1GradientProfile } from "@/utils/snapmakerU1ThreeMf";
import { useOpenSCAD } from "@/hooks/useOpenSCAD";
import { useLocalProjectBackup } from "@/hooks/useLocalProjectBackup";
import { useModelThumbnails } from "@/hooks/useModelThumbnails";
import { useModelExport } from "@/hooks/useModelExport";
import { formatStorageBytes } from "@/lib/storageStatus";
import { useToast } from "@/hooks/use-toast";
import { fetchScadSourceFromUrl } from "@/lib/scadUrlImport";
import { parseViewerModelLink, createViewerModelLink, type LinkParameterValue } from "@/lib/modelDeepLinks";
import { applyLinkParameters } from "@/lib/applyLinkParameters";
import {
  inspectGithubScadUrl,
  downloadGithubScadProject,
  getGithubScadSelection,
  isGithubRepositoryUrl,
  type GithubScadInspection,
} from "@/lib/githubScadImport";
import {
  finalizeScadFolderImport,
  readScadImportFile,
  readScadImportFolder,
  type PendingScadFolderImport,
} from "@/lib/scadImport";
import { updateParameter } from "@/lib/utils";
import {
  getModelRepositories,
  modelRepositoryUrl,
} from "@/lib/modelRepositories";
import {
  BUILT_IN_MODELS_REFRESH_INTERVAL_MS,
  builtInModelRecordId,
  createUploadedModel,
  getBuiltInCatalog,
  getLocalModels,
  getStoredModel,
  setLastOpenedLocalModel,
  loadBuiltInProject,
  removeUploadedModel,
  saveBuiltInWorkingCopy,
  saveLocalModel,
  type BuiltInModel,
  type LocalModelRecord,
} from "@/services/localModelLibrary";
import {
  normalizeOpenScadProject,
  replaceOpenScadProjectFileContent,
} from "@shared/openScadProject";
import parseParameters from "@shared/parseParameters";
import { validateParameterValue } from "@/utils/parameterUtils";
import type { Parameter } from "@shared/types";
import {
  OPENSCAD_EXPORT_FORMATS,
} from "@/lib/openScadExportFormats";
import {
  ArrowLeft,
  Box,
  Bookmark,
  Check,
  Clock3,
  Code2,
  Download,
  FileUp,
  FolderOpen,
  Link2,
  Lock,
  Unlock,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";

// Workspace code (Three.js preview, CodeMirror editor, chain generator) is
// loaded on demand so the gallery shell stays light on first paint.
const LocalOpenScadPreview = lazy(() =>
  import("@/components/viewer/LocalOpenScadPreview").then((m) => ({ default: m.LocalOpenScadPreview })),
);
const ProjectFilesEditor = lazy(() =>
  import("@/components/parameter/ProjectFilesEditor").then((m) => ({ default: m.ProjectFilesEditor })),
);
const ChainGeneratorPanel = lazy(() =>
  import("@/components/experimental/ChainGeneratorPanel").then((m) => ({ default: m.ChainGeneratorPanel })),
);
const workspaceFallback = (
  <div role="status" className="flex min-h-40 items-center justify-center p-6 text-sm text-adam-neutral-300">
    Loading workspace…
  </div>
);

const supportedSourceFile = /\.scad(?:\.txt)?$/i;
const refreshTime = (updatedAt: number) => new Date(updatedAt).toLocaleString();

export function ModelGalleryView() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const uploadConfirmationRef = useRef<{ dismiss: () => void } | null>(null);
  const showUploadConfirmation = (name: string) => {
    uploadConfirmationRef.current?.dismiss();
    uploadConfirmationRef.current = toast({
      title: 'Model uploaded',
      description: `${name} is saved in this browser.`,
    });
  };
  const dismissUploadConfirmation = () => {
    uploadConfirmationRef.current?.dismiss();
    uploadConfirmationRef.current = null;
  };
  const [builtIns, setBuiltIns] = useState<BuiltInModel[]>([]);
  const [builtInsUpdatedAt, setBuiltInsUpdatedAt] = useState<number | null>(
    null,
  );
  const [isBuiltInCache, setIsBuiltInCache] = useState(false);
  const [localModels, setLocalModels] = useState<LocalModelRecord[]>([]);
  const [isLoadingGallery, setIsLoadingGallery] = useState(true);
  const [isReloading, setIsReloading] = useState(false);
  const [search, setSearch] = useState("");
  const [repositoryFilter, setRepositoryFilter] = useState("all");
  const deepLinkHandledRef = useRef(false);
  const libraryLinkHandledRef = useRef(false);
  const [activeRecord, setActiveRecord] = useState<LocalModelRecord | null>(
    null,
  );
  // Parameter commits can arrive before a previous IndexedDB write resolves.
  // Keep their next source in a synchronous ref and persist in commit order.
  const activeRecordRef = useRef<LocalModelRecord | null>(null);
  const parameterSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    activeRecordRef.current = activeRecord;
  }, [activeRecord]);
  const [isOpeningModel, setIsOpeningModel] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingFolder, setPendingFolder] =
    useState<PendingScadFolderImport | null>(null);
  const [folderEntrypoint, setFolderEntrypoint] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [showUrlImport, setShowUrlImport] = useState(false);
  const [urlToImport, setUrlToImport] = useState("");
  const [githubInspection, setGithubInspection] = useState<GithubScadInspection | null>(null);
  const [githubScope, setGithubScope] = useState("");
  const [githubEntrypoint, setGithubEntrypoint] = useState("");
  const [urlImportProgress, setUrlImportProgress] = useState<string | null>(null);
  const [layoutLocked, setLayoutLocked] = useState(false);
  // Fast STL preview remains session-only and does not enable visual movement.
  const [fastPreviewEnabled, setFastPreviewEnabled] = useState(false);
  const [outputLimitMiB, setOutputLimitMiB] = useState<OpenScadOutputLimitMiB>(OPENSCAD_DEFAULT_OUTPUT_LIMIT_MIB);
  // Gradient is a standard per-model tab. Mount its worker only after the
  // user enters it; returning to Source keeps the active gradient and export.
  const [modelControls, setModelControls] = useState<{
    modelId: string; tab: 'source' | 'gradient'; gradientOpened: boolean;
  } | null>(null);
  const controlsForModel = modelControls?.modelId === activeRecord?.id ? modelControls : null;
  const controlTab = controlsForModel?.tab ?? 'source';
  const gradientEnabled = controlsForModel?.gradientOpened ?? false;
  const [gradientControlsHost, setGradientControlsHost] = useState<HTMLDivElement | null>(null);
  useEffect(() => { setModelControls(null); }, [activeRecord?.id]);
  const selectControlTab = (tab: 'source' | 'gradient') => {
    if (!activeRecord) return;
    setModelControls(previous => ({
      modelId: activeRecord.id, tab,
      gradientOpened: tab === 'gradient' || (previous?.modelId === activeRecord.id && previous.gradientOpened),
    }));
  };
  const gradientActive = gradientEnabled && controlTab === 'gradient';
  const [sourceMoveEnabled, setSourceMoveEnabled] = useState(false);
  const [chainVisible, setChainVisible] = useState(false);
  const [chainConfig, setChainConfig] = useState(() => createChain(5));
  // Same pattern as Scroll lock: panel starts collapsed, presets stay saved per model.
  const [savedVariantsVisible, setSavedVariantsVisible] = useState(false);
  useEffect(() => {
    // Signal that the server-rendered gallery is interactive after hydration.
    // Browser automation must not dispatch actions against inert SSR markup.
    document.documentElement.dataset.brepiaClientReady = "true";
    return () => {
      delete document.documentElement.dataset.brepiaClientReady;
    };
  }, []);

  const { previewProjectColored, writeFile } = useOpenSCAD();

  const refreshLocalModels = useCallback(async () => {
    setLocalModels(await getLocalModels());
  }, []);

  const {
    isBackupBusy,
    storageStatus,
    clearViewerData,
    downloadProjectBackup,
    restoreProjectBackup,
  } = useLocalProjectBackup({
    onRestored: refreshLocalModels,
    onCleared: useCallback(() => {
      setActiveRecord(null);
      setLocalModels([]);
      setBuiltIns([]);
      setBuiltInsUpdatedAt(null);
    }, []),
    onError: setErrorMessage,
  });


  const reloadBuiltIns = useCallback(
    async (force = false) => {
      setIsReloading(true);
      setErrorMessage(null);
      try {
        const result = await getBuiltInCatalog(force);
        setBuiltIns(result.models);
        setBuiltInsUpdatedAt(result.updatedAt);
        setIsBuiltInCache(result.fromCache);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Could not load built-in models.";
        setErrorMessage(message);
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
    [toast],
  );

  useEffect(() => {
    void Promise.all([reloadBuiltIns(), refreshLocalModels()]).catch(
      (error: unknown) => {
        const message =
          error instanceof Error
            ? error.message
            : "Could not load the local model gallery.";
        setErrorMessage(message);
        setIsLoadingGallery(false);
      },
    );
    const refreshTimer = window.setInterval(() => {
      void reloadBuiltIns();
    }, BUILT_IN_MODELS_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(refreshTimer);
  }, [refreshLocalModels, reloadBuiltIns]);

  const filteredBuiltIns = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return builtIns.filter((model) =>
      (repositoryFilter === "all" || model.repositoryId === repositoryFilter) &&
      (!needle || `${model.name} ${model.category} ${model.path}`
        .toLocaleLowerCase().includes(needle)),
    );
  }, [builtIns, search, repositoryFilter]);
  const builtInGalleryCards = useMemo(
    () => buildBuiltInGalleryCards(filteredBuiltIns, search),
    [filteredBuiltIns, search],
  );
  const filteredUploads = useMemo(() => {
    // Choosing a specific curated library excludes local browser uploads.
    if (repositoryFilter !== "all" && repositoryFilter !== "uploads") return [];
    const needle = search.trim().toLocaleLowerCase();
    if (!needle) return localModels;
    return localModels.filter((model) =>
      `${model.name} ${model.project.entrypointPath}`
        .toLocaleLowerCase()
        .includes(needle),
    );
  }, [localModels, search, repositoryFilter]);

  const thumbnails = useModelThumbnails({
    localModels,
    builtIns,
    builtInGalleryCards,
    previewProjectColored,
    writeFile,
  });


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
    entry: BuiltInModel,
    sharedParameters?: Record<string, LinkParameterValue>,
  ) => {
    setIsOpeningModel(true);
    setErrorMessage(null);
    try {
      const id = builtInModelRecordId(entry.path, entry.repositoryId);
      const saved = await getStoredModel(id);
      let record = saved;
      if (
        !saved ||
        saved.origin !== "built-in" ||
        saved.sourceSha !== entry.sha ||
        saved.sourcePresetSha !== entry.presetSha
      ) {
        const loaded = await loadBuiltInProject(entry);
        if (saved?.origin === "built-in" && saved.baseProject) {
          const oldBaseline = new Map(
            saved.baseProject.files.map((file) => [file.path, file.content]),
          );
          const oldWorking = new Map(
            saved.project.files.map((file) => [file.path, file.content]),
          );
          const nextFiles = loaded.project.files.map((file) => ({
            ...file,
            content:
              oldWorking.get(file.path) !== undefined &&
              oldWorking.get(file.path) !== oldBaseline.get(file.path)
                ? oldWorking.get(file.path)!
                : file.content,
          }));
          const latestProject = normalizeOpenScadProject({
            ...loaded.project,
            files: nextFiles,
          });
          const remote = loaded.savedVariants;
          const local = saved.savedVariants;
          const variants = local && remote ? {
            originalParameters: remote.originalParameters,
            parameterSets: { ...remote.parameterSets, ...local.parameterSets },
            activeName: local.activeName,
          } : local ?? remote;
          record = await saveBuiltInWorkingCopy({
            entry,
            ...loaded,
            project: latestProject,
            baseProject: loaded.project,
            savedVariants: variants,
          });
        } else {
          record = await saveBuiltInWorkingCopy({
            entry,
            ...loaded,
            baseProject: loaded.project,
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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoadingGallery, isReloading, builtIns]);

  const openUploadedModel = (record: LocalModelRecord) => {
    setErrorMessage(null);
    setActiveRecord(record);
    void setLastOpenedLocalModel(record.id);
  };

  const persistRecord = async (next: LocalModelRecord) => {
    const saved = { ...next, updatedAt: new Date().toISOString() };
    await saveLocalModel(saved);
    await setLastOpenedLocalModel(saved.id);
    setActiveRecord(saved);
    if (next.origin === "upload") await refreshLocalModels();
  };

  const {
    handlePreviewExportStateChange,
    exportingFormat,
    gradientThreeMf,
    exportFormatAvailable,
    exportModel,
  } = useModelExport({ activeRecord, gradientEnabled });


  const saveActiveRecord = async () => {
    if (!activeRecord) return;
    try {
      const saved = { ...activeRecord, updatedAt: new Date().toISOString() };
      await saveLocalModel(saved);
      await setLastOpenedLocalModel(saved.id);
      setActiveRecord(saved);
      if (saved.origin === "upload") await refreshLocalModels();
      toast({
        title: "Saved locally",
        description: `${saved.name} and its files are now stored in this browser.`,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not save locally.";
      setErrorMessage(message);
      toast({
        title: "Could not save",
        description: message,
        variant: "destructive",
      });
    }
  };

  const saveProjectFile = async (path: string, content: string) => {
    if (!activeRecord) throw new Error("No model is selected.");
    const project = replaceOpenScadProjectFileContent(
      activeRecord.project,
      path,
      content,
    );
    await persistRecord({ ...activeRecord, project });
  };

  const changeParameter = async (
    parameter: Parameter,
    value: Parameter["value"],
  ) => {
    const record = activeRecordRef.current ?? activeRecord;
    if (!record) return;
    const entrypoint = record.project.files.find(
      (file) => file.path === record.project.entrypointPath,
    );
    if (!entrypoint) return;
    const safeValue = !parameter.type || parameter.type === "number"
      ? validateParameterValue(parameter, value) : value;
    const code = updateParameter(entrypoint.content, { ...parameter, value: safeValue });
    if (code === entrypoint.content) return;
    const project = replaceOpenScadProjectFileContent(
      record.project,
      record.project.entrypointPath,
      code,
    );
    const next = { ...record, project, updatedAt: new Date().toISOString() };
    activeRecordRef.current = next;
    // Immediately recompile the newest source; waiting for disk writes here
    // makes quick enum/slider changes render and save out of order.
    setActiveRecord(next);
    const write = parameterSaveQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        await saveLocalModel(next);
        if (next.origin === "upload") await refreshLocalModels();
      });
    parameterSaveQueueRef.current = write;
    try {
      await write;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not save parameter.";
      setErrorMessage(message);
      toast({ title: "Parameter save failed", description: message, variant: "destructive" });
    }
  };

  const savedVariantActions = createSavedVariantActions({
    activeRecord, activeRecordRef,
    saveQueueRef: parameterSaveQueueRef,
    setActiveRecord, refreshLocalModels, toast,
  });

  const uploadSourceFile = async (file: File) => {
    if (!supportedSourceFile.test(file.name)) {
      throw new Error(
        "Choose an OpenSCAD .scad file, or upload a project folder with its dependencies.",
      );
    }
    const code = await readScadImportFile(file);
    return createUploadedModel({
      name: file.name.replace(/\.scad(?:\.txt)?$/i, "").trim(),
      project: normalizeOpenScadProject({
        schemaVersion: 1,
        entrypointPath: file.name.replace(/\.scad\.txt$/i, ".scad"),
        files: [
          { path: file.name.replace(/\.scad\.txt$/i, ".scad"), content: code },
        ],
      }),
    });
  };

  const resetGithubSelection = () => {
    setGithubInspection(null);
    setGithubScope("");
    setGithubEntrypoint("");
    setUrlImportProgress(null);
    setErrorMessage(null);
  };

  const importSourceUrl = async (linkedUrl?: string, sharedParameters?: Record<string, LinkParameterValue>) => {
    if (isUploading) return;
    const sourceUrl = linkedUrl ?? urlToImport;
    const fromDeepLink = typeof linkedUrl === "string";
    setIsUploading(true);
    setErrorMessage(null);
    try {
      if (isGithubRepositoryUrl(sourceUrl)) {
        if (!githubInspection || fromDeepLink) {
          setUrlImportProgress("Reading GitHub repository...");
          const inspection = await inspectGithubScadUrl(sourceUrl);
          const scope = inspection.suggestedScope;
          const selection = getGithubScadSelection(inspection, scope);
          const selectedEntrypoint = inspection.suggestedEntrypoint ||
            (!fromDeepLink || selection.entrypoints.length === 1
              ? selection.entrypoints[0] || "" : "");
          setGithubInspection(inspection);
          setGithubScope(scope);
          setGithubEntrypoint(selectedEntrypoint);
          if (fromDeepLink && selectedEntrypoint) {
            setUrlImportProgress("Downloading linked GitHub model...");
            const result = await downloadGithubScadProject(inspection, scope, selectedEntrypoint);
            const record = await createUploadedModel({
              name: result.title, project: result.project, assets: result.assets,
              savedVariants: result.savedVariants,
            });
            await refreshLocalModels();
            openUploadedModel(await applySharedParameters(record, sharedParameters));
            if (result.savedVariants) {
              setSavedVariantsVisible(true);
              toast({ title: "Customizer presets loaded",
                description: Object.keys(result.savedVariants.parameterSets).length +
                  " presets found in " + result.presetFile + "." });
            } else if (result.presetWarning) {
              toast({ title: "Customizer JSON skipped", description: result.presetWarning,
                variant: "destructive" });
            }
            resetGithubSelection();
            setShowUrlImport(false);
            setUrlToImport("");
            return;
          }
          setShowUrlImport(true);
          setUrlImportProgress(null);
          return;
        }

        const selected = getGithubScadSelection(githubInspection, githubScope);
        if (!selected.entrypoints.includes(githubEntrypoint)) {
          throw new Error("Select an OpenSCAD entrypoint to import.");
        }
        const result = await downloadGithubScadProject(
          githubInspection,
          githubScope,
          githubEntrypoint,
          (completed, total) => setUrlImportProgress(`Downloading ${completed} / ${total} files...`),
        );
        setUrlImportProgress("Saving project in this browser...");
        const record = await createUploadedModel({
          name: result.title,
          project: result.project,
          assets: result.assets,
          savedVariants: result.savedVariants,
        });
        await refreshLocalModels();
        openUploadedModel(await applySharedParameters(record, sharedParameters));
        if (result.savedVariants) setSavedVariantsVisible(true);
        if (result.presetWarning) {
          toast({ title: "Customizer JSON skipped", description: result.presetWarning,
            variant: "destructive" });
        }
        dismissUploadConfirmation();
        uploadConfirmationRef.current = toast({
          title: "GitHub project imported",
          description: `${result.title}: ${result.importedFiles} supported file(s) saved locally. ${result.skippedFiles} other repository entries were skipped.${result.savedVariants ? ` ${Object.keys(result.savedVariants.parameterSets).length} Customizer presets loaded from ${result.presetFile}.` : ""}`,
        });
        resetGithubSelection();
        setShowUrlImport(false);
        setUrlToImport("");
        return;
      }

      setUrlImportProgress("Downloading OpenSCAD file...");
      const { filename, bytes } = await fetchScadSourceFromUrl(sourceUrl);
      const file = new File([new Uint8Array(bytes)], filename, { type: "text/plain" });
      const record = await uploadSourceFile(file);
      await refreshLocalModels();
      openUploadedModel(await applySharedParameters(record, sharedParameters));
      showUploadConfirmation(record.name);
      resetGithubSelection();
      setShowUrlImport(false);
      setUrlToImport("");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not import this URL.";
      // A single inline alert is more useful than overlapping destructive toasts.
      setErrorMessage(message);
      setUrlImportProgress(null);
    } finally {
      setIsUploading(false);
    }
  };

  // Only the initial URL is consumed; navigation and unrelated query parameters are untouched.
  useEffect(() => {
    if (deepLinkHandledRef.current) return;
    deepLinkHandledRef.current = true;
    let link: ReturnType<typeof parseViewerModelLink>;
    try {
      link = parseViewerModelLink(window.location.search);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Invalid model link.");
      return;
    }
    if (!link) return;
    if (link.kind === "url") {
      setShowUrlImport(true);
      setUrlToImport(link.url);
      void importSourceUrl(link.url, link.parameters);
    }
  // This is an intentional one-shot deep-link bootstrap, not a reactive import.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const uploadFolder = async (files: File[]) => {
    const result = await readScadImportFolder(files);
    if (result.kind === "entrypoint-required") {
      setPendingFolder(result.pending);
      setFolderEntrypoint(result.pending.entrypointCandidates[0] ?? "");
      return;
    }
    const record = await createUploadedModel({
      name: result.title,
      project: result.project,
      assets: result.assets,
    });
    await refreshLocalModels();
    openUploadedModel(record);
    showUploadConfirmation(record.name);
  };

  useEffect(() => {
    const input = folderInputRef.current;
    if (!input) return;
    input.setAttribute("webkitdirectory", "");
    input.setAttribute("directory", "");
  }, []);

  const onChooseFiles = async (files: File[]) => {
    if (!files.length) return;
    setIsUploading(true);
    setErrorMessage(null);
    try {
      if (files.length === 1 && supportedSourceFile.test(files[0].name)) {
        const record = await uploadSourceFile(files[0]);
        await refreshLocalModels();
        openUploadedModel(record);
        showUploadConfirmation(record.name);
      } else {
        await uploadFolder(files);
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not upload this model.";
      setErrorMessage(message);
      toast({
        title: "Upload failed",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsUploading(false);
    }
  };

  const finishFolderUpload = async () => {
    if (!pendingFolder || !folderEntrypoint) return;
    setIsUploading(true);
    try {
      const project = finalizeScadFolderImport(pendingFolder, folderEntrypoint);
      const record = await createUploadedModel({
        name: pendingFolder.title,
        project,
        assets: pendingFolder.assets,
      });
      setPendingFolder(null);
      setFolderEntrypoint("");
      await refreshLocalModels();
      openUploadedModel(record);
      showUploadConfirmation(record.name);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not upload this model folder.";
      setErrorMessage(message);
      toast({
        title: "Upload failed",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsUploading(false);
    }
  };

  const deleteUpload = async (record: LocalModelRecord) => {
    if (!window.confirm(`Remove “${record.name}” from this browser?`)) return;
    try {
      await removeUploadedModel(record.id);
      setLocalModels((models) =>
        models.filter((model) => model.id !== record.id),
      );
      if (activeRecord?.id === record.id) setActiveRecord(null);
      toast({
        title: "Model removed",
        description: `${record.name} was removed from this browser.`,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not remove this model.";
      toast({
        title: "Could not remove model",
        description: message,
        variant: "destructive",
      });
    }
  };

  const backToGallery = () => {
    setActiveRecord(null);
    setErrorMessage(null);
  };

  const parameters = useMemo(() => {
    if (!activeRecord) return [];
    const entrypoint = activeRecord.project.files.find(
      (file) => file.path === activeRecord.project.entrypointPath,
    );
    return entrypoint ? parseParameters(entrypoint.content) : [];
  }, [activeRecord]);

  const openChainPreview = async (source: string) => {
    const name = "Brepia chain";
    const project = normalizeOpenScadProject({
      schemaVersion: 1,
      entrypointPath: "brepia-chain.scad",
      files: [{ path: "brepia-chain.scad", content: source }],
    });
    const record = await createUploadedModel({name, project});
    await saveLocalModel(record);
    await refreshLocalModels();
    setActiveRecord(record);
    setChainVisible(false);
    await setLastOpenedLocalModel(record.id);
  };

  if (chainVisible) {
    return <main className="flex h-full min-h-0 flex-col bg-[#191a1a] p-2 text-adam-text-primary sm:p-4">
      <Suspense fallback={workspaceFallback}>
        <ChainGeneratorPanel config={chainConfig} onConfigChange={setChainConfig} onClose={() => setChainVisible(false)} onOpenPreview={openChainPreview} />
      </Suspense>
    </main>;
  }

  if (activeRecord) {
    return (
      <main className="flex h-full min-h-0 flex-col bg-[#191a1a] text-adam-text-primary">
        <header
          data-testid="model-editor-header"
          className="flex shrink-0 flex-col gap-1 border-b border-adam-neutral-700 px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-11 w-11 shrink-0"
              aria-label="Back to model gallery"
              onClick={backToGallery}
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold" title={activeRecord.name}>
                {activeRecord.name}
              </p>
              <p className="truncate font-mono text-[10px] text-adam-neutral-400" title={activeRecord.project.entrypointPath}>
                {activeRecord.project.entrypointPath}
              </p>
            </div>
          </div>
          <div className="flex w-full min-w-0 shrink-0 items-center justify-end gap-1 sm:w-auto">
            {activeRecord.origin === "built-in" && activeRecord.sourceRepositoryId && activeRecord.sourcePath && (
              <Button type="button" variant="outline" size="sm"
                className="h-10 w-10 shrink-0 gap-1 px-0 sm:w-auto sm:px-3"
                aria-label="Share model link"
                title="Copy model link"
                onClick={() => {
                  const url = createViewerModelLink({
                    kind: "library",
                    repositoryId: activeRecord.sourceRepositoryId!,
                    path: activeRecord.sourcePath!,
                    ...(parameters.length
                      ? {
                          parameters: Object.fromEntries(
                            parameters.map((parameter) => [parameter.name, parameter.value]),
                          ),
                        }
                      : {}),
                  });
                  void navigator.clipboard.writeText(url).then(
                    () => toast({ title: "Model link copied", description: "Share this link to open the model with the current parameter values." }),
                    () => toast({ title: "Could not copy link", description: url, variant: "destructive" }),
                  );
                }}>
                <Link2 className="h-4 w-4" />
                <span className="hidden sm:inline">Share</span>
              </Button>
            )}
            <RepositoryLink compact />
            <ExperimentalMenu
              fastPreviewEnabled={fastPreviewEnabled}
              onFastPreviewChange={setFastPreviewEnabled}
              sourceMoveEnabled={sourceMoveEnabled}
              onSourceMoveChange={setSourceMoveEnabled}
              outputLimitMiB={outputLimitMiB}
              onOutputLimitChange={setOutputLimitMiB}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    exportingFormat !== null ||
                    !(
                      ["stl", "scad", "dxf"] as const
                    ).some(exportFormatAvailable) &&
                    !OPENSCAD_EXPORT_FORMATS.some(
                      (format) => format.enabled && exportFormatAvailable(format.id),
                    )
                  }
                  className="h-11 min-h-11 gap-1.5 px-2.5 text-[11px]"
                  aria-label="Export model"
                >
                  {exportingFormat ? (
                    <ActivityIndicator
                      label={`Exporting ${exportingFormat.toUpperCase()}`}
                      size="sm"
                    />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  Export
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-[min(80vh,36rem)] w-64 overflow-y-auto">
                {OPENSCAD_EXPORT_FORMATS.filter(
                  (format) => format.enabled && (format.id === "stl" || format.id === "3mf"),
                ).map((format) => (
                  <Fragment key={format.id}>
                    <DropdownMenuItem
                      disabled={!exportFormatAvailable(format.id) || exportingFormat !== null}
                      onSelect={() => void exportModel(format.id)}
                    >
                      <span>{format.label}</span>
                      <span className="ml-auto truncate pl-3 text-xs text-adam-neutral-400">
                        {format.id==="3mf"&&gradientThreeMf?"Physical gradient":format.description}
                      </span>
                    </DropdownMenuItem>
                    {format.id === "3mf" && (
                      <>
                        <DropdownMenuSeparator className="mx-2" />
                        {!gradientThreeMf&&<>
                        <DropdownMenuLabel className="px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-adam-neutral-300">
                          Orca Color
                        </DropdownMenuLabel>
                        {(["orca3mf", "orcaparts3mf"] as const).map((orcaFormat) => (
                          <DropdownMenuItem
                            key={orcaFormat}
                            aria-label={orcaFormat === "orca3mf" ? "Orca Color: Single Object" : "Orca Color: Parts"}
                            disabled={!exportFormatAvailable(orcaFormat) || exportingFormat !== null}
                            onSelect={() => void exportModel(orcaFormat)}
                            className="flex min-h-11 flex-col items-start gap-0.5 pl-4"
                          >
                            <span className="font-medium">
                              {orcaFormat === "orca3mf" ? "Single Object" : "Parts"}
                            </span>
                            <span className="text-xs text-adam-neutral-400">
                              {orcaFormat === "orca3mf"
                                ? "All colors, one object (.3MF)"
                                : "Separate parts when possible (.3MF)"}
                            </span>
                          </DropdownMenuItem>
                        ))}
                        <DropdownMenuSeparator className="mx-2" />
                        </>}
                        <DropdownMenuLabel className="px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-adam-neutral-300">
                          Snapmaker U1 3MF
                        </DropdownMenuLabel>
                        {(["0.2","0.4"] as const).map((nozzle) => (
                          <Fragment key={nozzle}>
                            {(gradientThreeMf?["orcaparts3mf"] as const:["orca3mf","orcaparts3mf"] as const).map((variant) => (
                              <DropdownMenuItem
                                key={variant}
                                aria-label={"Snapmaker U1: " + nozzle + " mm: " + (gradientThreeMf?"Gradient":variant === "orca3mf" ? "Single Object" : "Parts")}
                                disabled={!exportFormatAvailable(variant) || exportingFormat !== null || !!gradientThreeMf&&!matchesU1GradientProfile(nozzle,gradientThreeMf)}
                                onSelect={() => void exportModel(variant,nozzle)}
                                className="flex min-h-11 flex-col items-start gap-0.5 pl-4"
                              >
                                <span className="font-medium">{"U1 " + nozzle + " mm" + (gradientThreeMf?"":(" · "+(variant === "orca3mf" ? "Single Object" : "Parts")))}</span>
                                <span className="text-xs text-adam-neutral-400">{gradientThreeMf&&!matchesU1GradientProfile(nozzle,gradientThreeMf)?"Match gradient nozzle / line width":"Bed-centered 3MF with U1 profile"}</span>
                              </DropdownMenuItem>
                            ))}
                          </Fragment>
                        ))}
                        <DropdownMenuSeparator className="mx-2" />
                      </>
                    )}
                  </Fragment>
                ))}
                <DropdownMenuItem
                  disabled={!exportFormatAvailable("scad") || exportingFormat !== null}
                  onSelect={() => void exportModel("scad")}
                >
                  <span>.SCAD</span>
                  <span className="ml-auto text-xs text-adam-neutral-400">Source code</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              type="button"
              size="sm"
              onClick={() => void saveActiveRecord()}
              className="h-11 min-h-11 gap-1.5 px-2.5 text-[11px]"
            >
              <Check className="h-4 w-4" /> Save
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Clear local data"
              title="Clear local data (requires confirmation)"
              onClick={() => void clearViewerData()}
              className="h-11 w-11 shrink-0 text-adam-neutral-300"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </header>

        {errorMessage && (
          <div
            role="alert"
            className="mx-4 mt-3 flex items-start gap-2 rounded-md border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-200 sm:mx-6"
          >
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            {errorMessage}
          </div>
        )}

        <div
          data-testid="model-workspace"
          data-layout-locked={layoutLocked}
          className={cn(
            "grid min-h-0 flex-1 grid-cols-1 gap-3 p-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(350px,0.8fr)] lg:p-5",
            layoutLocked
              ? "grid-rows-[minmax(0,55fr)_minmax(0,45fr)] overflow-hidden lg:grid-rows-1"
              : "overflow-auto lg:overflow-hidden",
          )}
        >
          <Suspense fallback={workspaceFallback}>
          <LocalOpenScadPreview
            constrained={layoutLocked}
            key={activeRecord.id}
            modelId={activeRecord.id}
            project={activeRecord.project}
            assets={activeRecord.assetBlobs}
            experimentalEnabled={true}
            experimentalFastPreview={fastPreviewEnabled}
            outputLimitMiB={outputLimitMiB}
            gradientEnabled={gradientEnabled}
            gradientActive={gradientActive}
            gradientControlsHost={gradientControlsHost}
            sourceMoveEnabled={sourceMoveEnabled}
            onApplySourceMove={saveProjectFile}
            onExportStateChange={handlePreviewExportStateChange}
          />
          </Suspense>
          <aside className={cn(
            "flex min-w-0 flex-col overflow-hidden rounded-xl border border-adam-neutral-700 bg-adam-bg-secondary-dark",
            layoutLocked ? "min-h-0" : "min-h-[32rem] lg:min-h-0",
          )}>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-1 border-b border-adam-neutral-700 px-3 py-1.5 text-xs font-semibold">
              <div role="tablist" aria-label="Model controls" className="flex min-w-0 gap-1"
                onKeyDown={event => {
                  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                  event.preventDefault();
                  const next = event.key === 'Home' ? 'source' : event.key === 'End' ? 'gradient' : controlTab === 'source' ? 'gradient' : 'source';
                  selectControlTab(next);
                  document.getElementById(`model-${next}-tab`)?.focus();
                }}>
                {(['source', 'gradient'] as const).map(tab => <button key={tab} id={`model-${tab}-tab`}
                  type="button" role="tab" aria-selected={controlTab === tab} aria-controls={`model-${tab}-panel`}
                  tabIndex={controlTab === tab ? 0 : -1} onClick={() => selectControlTab(tab)}
                  className={cn("min-h-11 rounded-md px-2 py-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue", controlTab === tab ? "bg-adam-blue/20 text-adam-text-primary" : "text-adam-neutral-300 hover:bg-adam-neutral-800")}>
                  {tab === 'source' ? 'Source and parameters' : 'Gradient'}
                </button>)}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {!gradientActive && <button
                  type="button"
                  aria-label={savedVariantsVisible ? "Hide saved variants" : "Show saved variants"}
                  aria-pressed={savedVariantsVisible}
                  aria-expanded={savedVariantsVisible}
                  aria-controls="saved-variants-panel"
                  title={savedVariantsVisible ? "Hide Saved variants panel" : "Show Saved variants panel"}
                  onClick={() => setSavedVariantsVisible(value => !value)}
                  className={cn(
                    "inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue",
                    savedVariantsVisible
                      ? "bg-adam-blue/20 text-adam-text-primary"
                      : "text-adam-neutral-300 hover:bg-adam-neutral-800",
                  )}
                >
                  <Bookmark className="h-4 w-4" />
                  <span>Presets</span>
                </button>}
                <button
                    type="button"
                    aria-label={layoutLocked ? "Unlock viewer and parameters layout" : "Lock viewer and parameters layout"}
                  aria-pressed={layoutLocked}
                  title={layoutLocked ? "Return to normal page scrolling" : "Keep the 3D viewer visible while scrolling parameters"}
                  onClick={() => setLayoutLocked(value => !value)}
                  className={cn(
                    "inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue",
                    layoutLocked
                      ? "bg-adam-blue/20 text-adam-text-primary"
                      : "text-adam-neutral-300 hover:bg-adam-neutral-800",
                  )}
                >
                  {layoutLocked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                  <span>{layoutLocked ? "Scroll locked" : "Scroll on"}</span>
                </button>
              </div>
            </div>
            <div
              id="model-source-panel" role="tabpanel"
              aria-labelledby="model-source-tab"
              hidden={gradientActive}
              data-testid="model-parameters-scroll"
              className={cn(
                "min-h-0 flex-1 overflow-y-auto",
                gradientActive && "hidden",
                layoutLocked && "overscroll-contain touch-pan-y",
              )}
            >
              <Suspense fallback={workspaceFallback}>
              <ProjectFilesEditor
                key={`local:${activeRecord.id}:${activeRecord.project.files.length}`}
                project={activeRecord.project}
                onSaveFile={saveProjectFile}
                onEditorOpen={dismissUploadConfirmation}
              />
              </Suspense>
              {savedVariantsVisible && (
                <SavedVariantsPanel
                  key={activeRecord.id}
                  saved={activeRecord.savedVariants}
                  onCreate={savedVariantActions.create}
                  onApply={savedVariantActions.select}
                  onUpdate={savedVariantActions.update}
                  onRename={savedVariantActions.rename}
                  onDelete={savedVariantActions.remove}
                  onReset={savedVariantActions.reset}
                  onImport={(file) => { void savedVariantActions.importJson(file); }}
                  onExport={savedVariantActions.exportJson}
                />
              )}
              <section className="p-4">
                <h2 className="mb-3 text-xs font-semibold text-adam-text-primary">
                  Model parameters
                </h2>
                {parameters.length > 0 ? (
                  <div className="flex flex-col gap-4">
                    {parameters.map((parameter) => (
                      <ParameterInput
                        key={`${activeRecord.id}:${parameter.name}`}
                        param={parameter}
                        handleCommit={(next, value) => {
                          void changeParameter(next, value);
                        }}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="text-xs leading-relaxed text-adam-neutral-400">
                    This model has no exposed parameters. Open a source file
                    above to edit its OpenSCAD code.
                  </p>
                )}
              </section>
            </div>
            <div ref={setGradientControlsHost} id="model-gradient-panel" role="tabpanel"
              aria-labelledby="model-gradient-tab" hidden={!gradientActive}
              className={cn("min-h-0 flex-1 overflow-y-auto", !gradientActive && "hidden", layoutLocked && "overscroll-contain touch-pan-y")} />
          </aside>
        </div>
      </main>
    );
  }

  return (
    <main className="h-full min-h-0 overflow-auto bg-[#191a1a] text-adam-text-primary">
      <section className="mx-auto w-full max-w-[1440px] px-4 pb-16 pt-7 sm:px-8 sm:pt-10">
        <header className="flex flex-col justify-between gap-6 border-b border-adam-neutral-700 pb-7 sm:flex-row sm:items-end">
          <div className="max-w-2xl">
            <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-adam-neutral-400">
              Brepia-viewer / model library
            </p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              Model gallery
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-adam-neutral-400">
              View and edit OpenSCAD models directly in your browser. No sign-in
              required; uploaded models are saved locally on this device.
            </p>
            {storageStatus && storageStatus.usageBytes !== null && (
              <p className="mt-2 text-xs text-adam-neutral-400" data-testid="storage-status">
                Local storage: {formatStorageBytes(storageStatus.usageBytes)}
                {storageStatus.quotaBytes !== null &&
                  ` of ${formatStorageBytes(storageStatus.quotaBytes)} used`}
                {storageStatus.persisted === true
                  ? " · persistent"
                  : storageStatus.persisted === false
                    ? " · not persistent, the browser may clear it under storage pressure"
                    : ""}
                {storageStatus.nearQuota && (
                  <>
                    {" "}
                    <span className="text-amber-300">Storage is nearly full.</span>{" "}
                    <button
                      type="button"
                      className="font-medium underline underline-offset-4"
                      onClick={() => void downloadProjectBackup()}
                    >
                      Download a project backup
                    </button>
                  </>
                )}
              </p>
            )}
            <a
              href="/about/"
              className="mt-3 inline-flex min-h-9 items-center text-xs font-medium text-adam-neutral-200 underline underline-offset-4 hover:text-adam-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
            >
              How the OpenSCAD editor works
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <RepositoryLink />
            <ExperimentalMenu
              fastPreviewEnabled={fastPreviewEnabled}
              onFastPreviewChange={setFastPreviewEnabled}
              sourceMoveEnabled={sourceMoveEnabled}
              onSourceMoveChange={setSourceMoveEnabled}
              outputLimitMiB={outputLimitMiB}
              onOutputLimitChange={setOutputLimitMiB}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isBackupBusy || isUploading || isLoadingGallery}
                  className="gap-2 border-adam-neutral-700"
                >
                  <Download className="h-4 w-4" />
                  {isBackupBusy ? "Working..." : "Project backup"}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => void downloadProjectBackup()}>
                  Download backup (.zip)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => backupInputRef.current?.click()}>
                  Restore backup (.zip)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              type="button"
              variant="outline"
              onClick={() => void clearViewerData()}
              disabled={isLoadingGallery}
              className="gap-2 border-adam-neutral-700"
            >
              <Trash2 className="h-4 w-4" /> Clear local data
            </Button>
            <input
              ref={backupInputRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              disabled={isBackupBusy}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void restoreProjectBackup(file);
              }}
            />
            <input
              ref={fileInputRef}
              type="file"
              accept=".scad,.scad.txt"
              className="hidden"
              disabled={isUploading}
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = "";
                void onChooseFiles(files);
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              accept=".scad,.scad.txt,.stl,.off,.dxf,.svg,.dat"
              className="hidden"
              disabled={isUploading}
              onChange={(event) => {
                const files = Array.from(event.currentTarget.files ?? []);
                event.currentTarget.value = "";
                void onChooseFiles(files);
              }}
            />
            <Button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="gap-2 bg-adam-neutral-50 text-adam-neutral-800 hover:bg-adam-neutral-200"
            >
              {isUploading ? (
                <ActivityIndicator label="Uploading model" size="sm" />
              ) : (
                <FileUp className="h-4 w-4" />
              )}
              Upload model
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => folderInputRef.current?.click()}
              disabled={isUploading}
              className="gap-2 border-adam-neutral-700"
            >
              <FolderOpen className="h-4 w-4" /> Upload folder
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                resetGithubSelection();
                setShowUrlImport((value) => !value);
              }}
              disabled={isUploading}
              className="gap-2 border-adam-neutral-700"
              aria-expanded={showUrlImport}
            >
              <Link2 className="h-4 w-4" /> Import from URL
            </Button>
          </div>
        </header>

        {showUrlImport && (
          <form
            onSubmit={(event) => { event.preventDefault(); void importSourceUrl(); }}
            className="mt-4 rounded-lg border border-adam-neutral-700 p-3"
          >
            <label htmlFor="url-scad-import" className="mb-2 block text-sm font-medium">
              OpenSCAD file, folder or GitHub repository URL
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="url-scad-import"
                type="url"
                value={urlToImport}
                onChange={(event) => {
                  setUrlToImport(event.target.value);
                  resetGithubSelection();
                }}
                placeholder="https://github.com/owner/repository/tree/main"
                aria-label="OpenSCAD file or GitHub project URL"
                className="!border-[#818b92] hover:!border-[#a8b1b8] focus:!border-[#38bdf8] focus:!ring-2 focus:!ring-[#38bdf8]"
                disabled={isUploading}
                required
              />
              <Button type="submit" disabled={isUploading || !urlToImport.trim()}>
                {isUploading ? "Importing…" : githubInspection ? "Import selected project" : "Continue"}
              </Button>
            </div>
            <p className="mt-2 text-xs text-adam-neutral-400">
              Import a direct HTTPS .scad file, a GitHub file, a folder or a public repository.
            </p>
            {urlImportProgress && (
              <p role="status" className="mt-2 text-xs text-adam-neutral-200">
                {urlImportProgress}
              </p>
            )}
            {githubInspection && (
              <section className="mt-4 flex flex-col gap-3 rounded-md border border-adam-neutral-700 p-3" aria-label="Choose GitHub project">
                <p className="text-xs text-adam-neutral-300">
                  {githubInspection.owner}/{githubInspection.repository} · {githubInspection.branch}
                </p>
                <label className="flex flex-col gap-1 text-xs">
                  Project folder
                  <select
                    value={githubScope}
                    disabled={isUploading}
                    onChange={(event) => {
                      const nextScope = event.target.value;
                      setGithubScope(nextScope);
                      const options = getGithubScadSelection(githubInspection, nextScope);
                      setGithubEntrypoint(options.entrypoints[0] || "");
                      setErrorMessage(null);
                    }}
                    className="min-h-11 w-full rounded-md border border-adam-neutral-600 bg-adam-bg-dark px-3 py-2 text-adam-text-primary"
                  >
                    {githubInspection.scopes.map((scope) => (
                      <option key={scope} value={scope}>{scope || "/ (entire repository)"}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  OpenSCAD entrypoint
                  <select
                    value={githubEntrypoint}
                    disabled={isUploading}
                    onChange={(event) => setGithubEntrypoint(event.target.value)}
                    className="min-h-11 w-full rounded-md border border-adam-neutral-600 bg-adam-bg-dark px-3 py-2 text-adam-text-primary"
                  >
                    {getGithubScadSelection(githubInspection, githubScope).entrypoints.map((path) => (
                      <option key={path} value={path}>{path}</option>
                    ))}
                  </select>
                </label>
                <p className="text-xs text-adam-neutral-400">
                  {getGithubScadSelection(githubInspection, githubScope).sources.length} SCAD file(s),{" "}
                  {getGithubScadSelection(githubInspection, githubScope).assets.length} supported asset(s).
                  Other files are not downloaded. Choose a smaller folder if the project exceeds the import limits.
                </p>
              </section>
            )}
          </form>
        )}

        {errorMessage && !pendingFolder && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2 rounded-md border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-200"
          >
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            {errorMessage}
          </div>
        )}

        {pendingFolder && (
          <section
            className="mt-5 flex flex-col gap-3 rounded-lg border border-adam-neutral-700 bg-adam-background-1 p-4 sm:flex-row sm:items-end sm:justify-between"
            aria-label="Choose OpenSCAD entrypoint"
          >
            <div className="min-w-0">
              <h2 className="text-sm font-semibold">
                Choose the project entrypoint
              </h2>
              <p className="mt-1 text-xs text-adam-neutral-400">
                This folder contains multiple possible models. Choose which
                .scad file to preview.
              </p>
              <select
                value={folderEntrypoint}
                onChange={(event) => setFolderEntrypoint(event.target.value)}
                className="mt-3 w-full rounded-md border border-adam-neutral-700 bg-adam-bg-dark px-3 py-2 text-xs sm:w-96"
              >
                {pendingFolder.entrypointCandidates.map((path) => (
                  <option key={path} value={path}>
                    {path}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setPendingFolder(null);
                  setFolderEntrypoint("");
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => void finishFolderUpload()}
                disabled={isUploading || !folderEntrypoint}
              >
                {isUploading ? "Saving…" : "Upload project"}
              </Button>
            </div>
          </section>
        )}

        <div className="mt-6 flex flex-col gap-3 border-b border-adam-neutral-700 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <label className="relative block w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-adam-neutral-400" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search models or categories"
              className="h-10 border-adam-neutral-700 bg-adam-background-1 pl-9 text-sm"
              aria-label="Search models"
            />
          </label>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-adam-neutral-400">
            <label className="flex items-center gap-2">
              <span>Library</span>
              <select
                aria-label="Filter models by library"
                value={repositoryFilter}
                onChange={(event) => setRepositoryFilter(event.target.value)}
                className="h-10 max-w-[200px] rounded-md border border-adam-neutral-700 bg-adam-background-1 px-2 text-xs text-adam-text-primary"
              >
                <option value="all">All models</option>
                <option value="uploads">Uploaded models</option>
                {getModelRepositories().map((source) => (
                  <option key={source.id} value={source.id}>{source.label}</option>
                ))}
              </select>
            </label>
            {builtInsUpdatedAt !== null && (
              <span
                className="inline-flex items-center gap-1.5"
                title={isBuiltInCache ? "Visar cachelagrad katalog" : undefined}
              >
                <Clock3 className="h-3.5 w-3.5" />
                {isBuiltInCache
                  ? "Catalog last updated"
                  : "Models fetched"}: {refreshTime(builtInsUpdatedAt)}
              </span>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void reloadBuiltIns(true)}
              disabled={isReloading}
              className="h-8 gap-2 px-2 text-xs text-adam-neutral-300"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isReloading ? "animate-spin" : ""}`}
              />
              reload built in models
            </Button>
          </div>
        </div>

        {isLoadingGallery ? (
          <div className="flex min-h-64 items-center justify-center">
            <ActivityIndicator label="Loading model gallery" size="lg" />
          </div>
        ) : (
          <>
            {filteredUploads.length > 0 && (
              <section className="mt-7" aria-labelledby="uploads-title">
                <div className="mb-3 flex items-baseline justify-between gap-3">
                  <h2 id="uploads-title" className="text-sm font-semibold">
                    Uploaded models{" "}
                    <span className="ml-1 font-mono text-xs text-adam-neutral-400">
                      {filteredUploads.length}
                    </span>
                  </h2>
                  <span className="text-[10px] text-adam-neutral-500">
                    Saved in this browser
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {filteredUploads.map((record) => (
                    <article
                      key={record.id}
                      data-gallery-model-id={record.id}
                      className="group relative flex min-h-36 flex-col justify-between border border-adam-neutral-700 bg-adam-background-1 p-4 transition-colors hover:border-adam-neutral-500"
                    >
                      <button
                        type="button"
                        onClick={() => openUploadedModel(record)}
                        className="absolute inset-0 z-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
                        aria-label={`Open ${record.name}`}
                      />
                      <div className="pointer-events-none relative z-[1] mb-4 flex aspect-[16/9] items-center justify-center overflow-hidden border border-adam-neutral-700/70 bg-adam-neutral-900/50">
                        {thumbnails[record.id]?.revision ===
                        record.updatedAt ? (
                          <img
                            src={thumbnails[record.id].url}
                            alt={`Preview of ${record.name}`}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Box
                            className="h-8 w-8 text-adam-neutral-600"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <div className="pointer-events-none relative z-[1] flex items-start justify-between gap-3">
                        <div className="flex min-w-0 gap-3">
                          <Box className="mt-0.5 h-4 w-4 shrink-0 text-adam-neutral-300" />
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-medium">
                              {record.name}
                            </h3>
                            <p className="mt-1 truncate font-mono text-[10px] text-adam-neutral-500">
                              {record.project.entrypointPath}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="pointer-events-auto relative z-20 -mr-2 -mt-2 rounded p-2 text-adam-neutral-400 transition-colors hover:bg-red-950/50 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                          aria-label={`Remove ${record.name}`}
                          title="Remove uploaded model"
                          onClick={() => void deleteUpload(record)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="relative z-[1] mt-5 flex items-center justify-between text-[10px] text-adam-neutral-500 pointer-events-none">
                        <span>
                          {record.project.files.length} source{" "}
                          {record.project.files.length === 1 ? "file" : "files"}
                          {record.project.assets?.length
                            ? ` · ${record.project.assets.length} assets`
                            : ""}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Code2 className="h-3 w-3" /> Open editor
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {repositoryFilter !== "uploads" && (
            <section className="mt-8" aria-labelledby="builtins-title">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h2 id="builtins-title" className="text-sm font-semibold">
                  Built-in models{" "}
                  <span className="ml-1 font-mono text-xs text-adam-neutral-400">
                    {filteredBuiltIns.length}
                  </span>
                </h2>
                <div className="flex flex-wrap gap-3 text-[10px]">
                  {getModelRepositories().map((repository) => (
                    <a
                      key={repository.id}
                      href={modelRepositoryUrl(repository)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-adam-neutral-400 underline decoration-adam-neutral-600 underline-offset-4 hover:text-adam-text-primary"
                    >
                      {repository.label} · GitHub
                    </a>
                  ))}
                </div>
              </div>
              {filteredBuiltIns.length ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {builtInGalleryCards.map((item) => {
                    if (item.kind === "folder") {
                      const previewId = builtInModelRecordId(item.representative.path, item.repositoryId);
                      return (
                        <BuiltInFolderCard
                          key={item.key}
                          card={item}
                          repositoryLabel={getModelRepositories().find((source) => source.id === item.repositoryId)?.label ?? "Built-in models"}
                          thumbnailUrl={thumbnails[previewId]?.revision === item.representative.sha ? thumbnails[previewId]?.url : undefined}
                          disabled={isOpeningModel}
                          onOpen={openBuiltIn}
                          onOpenChainGenerator={
                            item.repositoryId === "parametric-designs" && /^links?$/i.test(item.folder)
                              ? () => setChainVisible(true)
                              : undefined
                          }
                        />
                      );
                    }
                    const entry = item.entry;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => void openBuiltIn(entry)}
                        disabled={isOpeningModel}
                        data-gallery-model-id={builtInModelRecordId(
                          entry.path,
                          entry.repositoryId,
                        )}
                        className="group flex min-h-64 flex-col justify-between border border-adam-neutral-700 bg-adam-background-1 p-4 text-left transition-colors hover:border-adam-neutral-500 hover:bg-adam-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue disabled:opacity-60"
                      >
                        <div className="mb-4 flex aspect-[16/9] items-center justify-center overflow-hidden border border-adam-neutral-700/70 bg-adam-neutral-900/50">
                          {thumbnails[
                            builtInModelRecordId(entry.path, entry.repositoryId)
                          ]?.revision === entry.sha ? (
                            <img
                              src={
                                thumbnails[
                                  builtInModelRecordId(
                                    entry.path,
                                    entry.repositoryId,
                                  )
                                ].url
                              }
                              alt={`Preview of ${entry.name}`}
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Box
                              className="h-8 w-8 text-adam-neutral-600"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 gap-3">
                            <Box className="mt-0.5 h-4 w-4 shrink-0 text-adam-neutral-300" />
                            <div className="min-w-0">
                              <h3 className="truncate text-sm font-medium">
                                {entry.name}
                              </h3>
                              <p className="mt-1 truncate text-[10px] text-adam-neutral-400">
                                {entry.category}
                              </p>
                            </div>
                          </div>
                        </div>
                        <div className="mt-5 flex items-center justify-between text-[10px] text-adam-neutral-500">
                          <span className="truncate font-mono">
                            {entry.path}
                          </span>
                          <span className="ml-3 shrink-0 group-hover:text-adam-text-primary">
                            View →
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex min-h-48 flex-col items-center justify-center border border-dashed border-adam-neutral-700 px-6 text-center">
                  <Box className="h-6 w-6 text-adam-neutral-500" />
                  <p className="mt-3 text-sm text-adam-neutral-300">
                    {builtIns.length
                      ? "No models match your search."
                      : "No built-in OpenSCAD models found."}
                  </p>
                  {builtIns.length === 0 && (
                    <div className="mt-2 flex flex-wrap justify-center gap-3">
                      {getModelRepositories().map((repository) => (
                        <a
                          key={repository.id}
                          className="text-xs text-adam-neutral-400 underline underline-offset-4"
                          href={modelRepositoryUrl(repository)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open {repository.label} on GitHub
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
            )}

            {!filteredUploads.length && !search && (
              <p className="mt-8 text-center text-xs text-adam-neutral-500">
                Upload a .scad file or an entire OpenSCAD project folder to add
                your own model.
              </p>
            )}
          </>
        )}
      </section>
    </main>
  );
}
