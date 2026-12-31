import { ActivityIndicator } from "@/components/brand";
import { BuiltInFolderCard } from "@/components/gallery/BuiltInFolderCard";
import { ModelThumbnail } from "@/components/gallery/ModelThumbnail";
import { GalleryDensityToggle } from "@/components/gallery/GalleryDensityToggle";
import { RecentModelsMenu } from "@/components/gallery/RecentModelsMenu";
import { OnboardingCard } from "@/components/gallery/OnboardingCard";
import { FilePathText } from "@/components/gallery/FilePathText";
import { ShareLinkPanel } from "@/components/gallery/ShareLinkPanel";
import { getPrintServices, type PrintService } from "@/config/printServices";
import { ExperimentalMenu } from "@/components/ExperimentalMenu";
import { ColorModeToggle } from "@/components/ColorModeToggle";
import {
  loadGalleryDensity,
  saveGalleryDensity,
  type GalleryDensity,
} from "@/lib/galleryDensity";
import { OPENSCAD_DEFAULT_OUTPUT_LIMIT_MIB, type OpenScadOutputLimitMiB } from "@/lib/openScadLimits";
import {
  effectiveLayoutLocked,
  loadLayoutScrollLockPreference,
  saveLayoutScrollLockPreference,
} from "@/lib/layoutScrollLock";
import { createChain } from "@/lib/chainGenerator/chainGenerator";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { captureCustomizerValues } from "@/lib/openScadPresets";
import { ModelInfoTab } from "@/components/viewer/ModelInfoTab";
import type { ProjectSnapshot } from "@/lib/projectHistory";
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
import { useModelExport, type ModelExportFormat } from "@/hooks/useModelExport";
import { useModelCatalog } from "@/hooks/useModelCatalog";
import { isGoodFirstModel, modelDisplayName, modelPurpose, modelWhatYouCanChange } from "@/lib/modelDisplay";
import { useOpenBuiltIn } from "@/hooks/useOpenBuiltIn";
import { supportedSourceFile, useSourceImport } from "@/hooks/useSourceImport";
import { formatStorageBytes } from "@/lib/storageStatus";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/useIsMobile";
import { createViewerModelLink } from "@/lib/modelDeepLinks";
import { forgetOpenModel, readOpenModelId, rememberOpenModel } from "@/lib/sessionRestore";
import { changedSettingsSummary } from "@/lib/parameterPanel";
import { formatParameterValue, humanizeEnumChoice, includedPartsSummary, translateKnownText } from "@/lib/parameterPresentation";
import { getGithubScadSelection } from "@/lib/githubScadImport";
import {
  finalizeScadFolderImport,
  readScadImportFolder,
  type PendingScadFolderImport,
} from "@/lib/scadImport";
import { updateParameter } from "@/lib/utils";
import {
  getModelRepositories,
  modelRepositoryUrl,
} from "@/lib/modelRepositories";
import {
  builtInModelRecordId,
  createUploadedModel,
  setLastOpenedLocalModel,
  removeUploadedModel,
  restoreProjectSnapshot,
  saveLocalModel,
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
  otherExportFormats,
  printingExportGuidance,
} from "@/lib/openScadExportFormats";
import {
  loadRecentModels,
  recordRecentModel,
  recentModelKey,
  type RecentModelEntry,
} from "@/lib/recentModels";
import { collectDroppedFiles } from "@/lib/dropImport";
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
  History,
  Link2,
  Lock,
  Unlock,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert,
  MoreHorizontal,
  X,
} from "lucide-react";
import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";

// Workspace code (Three.js preview, CodeMirror editor, chain generator) is
// loaded on demand so the gallery shell stays light on first paint.
// Only needed when an "Order print" handoff falls back to manual upload;
// lazy so it stays out of the gallery route chunk's bundle budget.
const OrderPrintConfirmDialog = lazy(() =>
  import("@/components/viewer/OrderPrintConfirmDialog").then((module) => ({
    default: module.OrderPrintConfirmDialog,
  })),
);
const PrintServiceFallbackPanel = lazy(() =>
  import("@/components/viewer/PrintServiceFallbackPanel").then((module) => ({
    default: module.PrintServiceFallbackPanel,
  })),
);
const ParametersPanel = lazy(() =>
  import("@/components/parameter/ParametersPanel").then((m) => ({ default: m.ParametersPanel })),
);
const SavedVariantsPanel = lazy(() =>
  import("@/components/parameter/SavedVariantsPanel").then((m) => ({ default: m.SavedVariantsPanel })),
);
const VersionHistoryPanel = lazy(() =>
  import("@/components/parameter/VersionHistoryPanel").then((m) => ({ default: m.VersionHistoryPanel })),
);
const HistoryPreviewBanner = lazy(() =>
  import("@/components/parameter/VersionHistoryPanel").then((m) => ({ default: m.HistoryPreviewBanner })),
);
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

// One explicit locale everywhere numbers/dates are formatted, so the UI
// never mixes e.g. "64 964,3" with "300.0" depending on the browser locale.

export function ModelGalleryView() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const moreGalleryButtonRef = useRef<HTMLButtonElement>(null);
  const urlImportInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const [activeRecord, setActiveRecord] = useState<LocalModelRecord | null>(
    null,
  );
  // Parameter commits can arrive before a previous IndexedDB write resolves.
  // Keep their next source in a synchronous ref and persist in commit order.
  const activeRecordRef = useRef<LocalModelRecord | null>(null);
  const parameterSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    activeRecordRef.current = activeRecord;
    if (activeRecord) {
      rememberOpenModel(window.sessionStorage, activeRecord.id);
    }
  }, [activeRecord]);
  // An update reload returns to the open model (parameters are
  // autosaved in the record) instead of the gallery. Only in the
  // same tab session, and never over an explicit model link.
  const sessionRestoreDoneRef = useRef(false);
  const [isOpeningModel, setIsOpeningModel] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingFolder, setPendingFolder] =
    useState<PendingScadFolderImport | null>(null);
  const [folderEntrypoint, setFolderEntrypoint] = useState("");
  // Fast STL preview remains session-only and does not enable visual movement.
  const [fastPreviewEnabled, setFastPreviewEnabled] = useState(false);
  const [outputLimitMiB, setOutputLimitMiB] = useState<OpenScadOutputLimitMiB>(OPENSCAD_DEFAULT_OUTPUT_LIMIT_MIB);
  // Gradient is a standard per-model tab. Mount its worker only after the
  // user enters it; returning to Customize keeps the active gradient and export.
  const [modelControls, setModelControls] = useState<{
    modelId: string; tab: 'source' | 'gradient' | 'info'; gradientOpened: boolean;
  } | null>(null);
  const controlsForModel = modelControls?.modelId === activeRecord?.id ? modelControls : null;
  const isMobileGallery = useIsMobile();
  // Scroll lock is on by default on mobile (the viewer stays at the
  // top while panels scroll below); an explicit lock-button choice
  // is persisted per device and wins on both form factors.
  const [layoutLockPreference, setLayoutLockPreference] = useState<boolean | null>(
    loadLayoutScrollLockPreference,
  );
  const layoutLocked = effectiveLayoutLocked(layoutLockPreference, isMobileGallery);
  const toggleLayoutLocked = () => {
    const next = !layoutLocked;
    setLayoutLockPreference(next);
    saveLayoutScrollLockPreference(next);
  };
  // The info sections hide behind the info tab on desktop too, exactly
  // as on mobile — no rows under the viewer by default.
  const controlTab = controlsForModel?.tab ?? 'source';
  const gradientEnabled = controlsForModel?.gradientOpened ?? false;
  const [gradientControlsHost, setGradientControlsHost] = useState<HTMLDivElement | null>(null);
  const [infoControlsHost, setInfoControlsHost] = useState<HTMLDivElement | null>(null);
  const [infoWarningCount, setInfoWarningCount] = useState(0);
  // History preview renders a snapshot in the model view without touching
  // the current record; it is cleared on navigation, restore and cancel.
  const [historyPreview, setHistoryPreview] = useState<{
    modelId: string;
    snapshot: ProjectSnapshot;
  } | null>(null);
  const [restoringHistoryPreview, setRestoringHistoryPreview] = useState(false);
  useEffect(() => {
    setHistoryPreview(null);
    setShareLink(null);
  }, [activeRecord?.id]);
  useEffect(() => {
    setModelControls(null);
    setVersionHistoryVisible(false);
    setInfoWarningCount(0);
  }, [activeRecord?.id]);
  const selectControlTab = (tab: 'source' | 'gradient' | 'info') => {
    if (!activeRecord) return;
    // Gradient works on the current model, never on a history preview.
    if (tab === 'gradient') setHistoryPreview(null);
    setModelControls(previous => ({
      modelId: activeRecord.id, tab,
      gradientOpened: tab === 'gradient' || (previous?.modelId === activeRecord.id && previous.gradientOpened),
    }));
  };
  const gradientActive = gradientEnabled && controlTab === 'gradient';
  const [sourceMoveEnabled, setSourceMoveEnabled] = useState(false);
  // Compact gallery grid is the standard; the toolbar icon switches to the
  // previous roomier cards and the choice persists per device.
  const [galleryDensity, setGalleryDensity] = useState<GalleryDensity>(loadGalleryDensity);
  const changeGalleryDensity = (density: GalleryDensity) => {
    setGalleryDensity(density);
    saveGalleryDensity(density);
  };
  const compactGallery = galleryDensity === "compact";
  const [chainVisible, setChainVisible] = useState(false);
  const [chainConfig, setChainConfig] = useState(() => createChain(5));
  // Same pattern as Scroll lock: panel starts collapsed, presets stay saved per model.
  const [savedVariantsVisible, setSavedVariantsVisible] = useState(false);
  // Presets stay collapsed behind their toggle by default on every
  // width: the JSON import/export block is expert clutter in the
  // beginner path. Opening a model never expands it.
  const revealSavedVariants = useCallback((_visible: boolean) => {
    setSavedVariantsVisible(false);
  }, []);
  const [versionHistoryVisible, setVersionHistoryVisible] = useState(false);
  // Project files and code live behind their own toggle in the same row
  // as Presets/History, collapsed by default like them.
  const [projectFilesVisible, setProjectFilesVisible] = useState(false);
  // Bumped on version restore so the file editor remounts and unsaved drafts
  // cannot mask (or later overwrite) the restored source.
  const [restoreCount, setRestoreCount] = useState(0);
  const [recentModels, setRecentModels] = useState<RecentModelEntry[]>(loadRecentModels);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [otherFormatsOpen, setOtherFormatsOpen] = useState(false);
  const [shareLink, setShareLink] = useState<string | null>(null);
  // Card metadata from pre-sliced estimates, lazy-loaded so the
  // gallery chunk stays light. First estimate per model only.
  const [estimateSummary, setEstimateSummary] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    void import("@/lib/printEstimates.json").then((module) => {
      if (cancelled) return;
      const data = (module as { default: { models: Record<string, { estimates: { dimensionsMm: {x:number;y:number;z:number}; printTimeSeconds: number; filaments: unknown[] }[] }> } }).default;
      const summary: Record<string, string> = {};
      for (const [key, model] of Object.entries(data.models)) {
        const estimate = model.estimates[0];
        if (!estimate) continue;
        const hours = estimate.printTimeSeconds / 3600;
        const time = hours >= 1 ? `about ${Math.round(hours)} h printer time` : `about ${Math.max(1, Math.round(estimate.printTimeSeconds / 60))} min printer time`;
        // Hide implausible dimensions rather than show wrong numbers
        // (a 9 × 9 × 1 mm key ring undermines trust in every card).
        const dims = [estimate.dimensionsMm.x, estimate.dimensionsMm.y, estimate.dimensionsMm.z];
        const plausible = dims.every((d) => d >= 5) && Math.max(...dims) >= 20;
        const size = plausible ? `${dims.map((d) => Math.round(d)).join(" × ")} mm · ` : "";
        summary[key] = `${size}${estimate.filaments.length} ${estimate.filaments.length === 1 ? "color" : "colors"} · ${time}`;
      }
      setEstimateSummary(summary);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  // Discreet autosave feedback in the editor header: parameter edits
  // save automatically, and the header says so when it happens.
  const [autosaveState, setAutosaveState] = useState<"idle" | "saving" | "saved">("idle");
  const autosaveTimerRef = useRef<number | null>(null);
  const markAutosaving = useCallback(() => {
    if (autosaveTimerRef.current !== null) window.clearTimeout(autosaveTimerRef.current);
    setAutosaveState("saving");
  }, []);
  const markAutosaved = useCallback(() => {
    setAutosaveState("saved");
    if (autosaveTimerRef.current !== null) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(() => setAutosaveState("idle"), 4000);
  }, []);
  const shareButtonRef = useRef<HTMLButtonElement>(null);
  const closeShareLink = useCallback(() => {
    setShareLink(null);
    shareButtonRef.current?.focus();
  }, []);
  const dragDepthRef = useRef(0);
  useEffect(() => {
    // Signal that the server-rendered gallery is interactive after hydration.
    // Browser automation must not dispatch actions against inert SSR markup.
    document.documentElement.dataset.brepiaClientReady = "true";
    return () => {
      delete document.documentElement.dataset.brepiaClientReady;
    };
  }, []);

  const { previewProjectColored, writeFile } = useOpenSCAD();

  const {
    builtIns,
    builtInsUpdatedAt,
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
  } = useModelCatalog({ onError: setErrorMessage });

  useEffect(() => {
    if (sessionRestoreDoneRef.current || isLoadingGallery || activeRecord) return;
    if (window.location.search) {
      sessionRestoreDoneRef.current = true;
      return;
    }
    const storedId = readOpenModelId(window.sessionStorage);
    if (!storedId) {
      sessionRestoreDoneRef.current = true;
      return;
    }
    const record = localModels.find((model) => model.id === storedId);
    if (record) {
      sessionRestoreDoneRef.current = true;
      setActiveRecord(record);
    } else if (localModels.length > 0) {
      sessionRestoreDoneRef.current = true;
    }
  }, [isLoadingGallery, localModels, activeRecord]);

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
      clearCatalog();
    }, [clearCatalog]),
    onError: setErrorMessage,
  });


  const { thumbnails, thumbnailStatus, invalidateThumbnail } = useModelThumbnails({
    localModels,
    builtIns,
    builtInGalleryCards,
    previewProjectColored,
    writeFile,
    galleryVisible: activeRecord === null,
  });


  const { openBuiltIn, applySharedParameters } = useOpenBuiltIn({
    builtIns,
    resolveBuiltIn,
    isLoadingGallery,
    isReloading,
    setActiveRecord,
    setErrorMessage,
    setIsOpeningModel,
    setSavedVariantsVisible: revealSavedVariants,
  });
  const openUploadedModel = (record: LocalModelRecord) => {
    setErrorMessage(null);
    setSavedVariantsVisible(false);
    setActiveRecord(record);
    void setLastOpenedLocalModel(record.id);
    setRecentModels(recordRecentModel({ kind: "upload", id: record.id, name: record.name }));
  };
  const openBuiltInAndRecord: typeof openBuiltIn = (entry) => {
    setRecentModels(recordRecentModel({
      kind: "built-in", repositoryId: entry.repositoryId, path: entry.path, name: entry.name,
    }));
    return openBuiltIn(entry);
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
    modelColorCount,
    modelDimensionsMm,
    exportFormatAvailable,
    exportFormatUnavailableReason,
    exportModel,
    orderingPrintServiceId,
    orderPrint,
    printServiceFallback,
    downloadPrintServiceFallback,
    dismissPrintServiceFallback,
  } = useModelExport({ activeRecord, gradientEnabled, historyPreviewing: !!historyPreview });
  // Disabled export choices say why, in the menu text and as a title.
  const exportDisabledReason = (format: ModelExportFormat): string | null =>
    exportingFormat !== null
      ? "Download in progress…"
      : exportFormatUnavailableReason(format);
  // Order print always confirms first: the model leaves brepia viewer for
  // an external service, and nothing is sent before the user agrees.
  const [pendingPrintService, setPendingPrintService] =
    useState<PrintService | null>(null);


  const saveActiveRecord = async () => {
    if (!activeRecord || historyPreview) return;
    try {
      const saved = { ...activeRecord, updatedAt: new Date().toISOString() };
      await saveLocalModel(saved);
      await setLastOpenedLocalModel(saved.id);
      setActiveRecord(saved);
      if (saved.origin === "upload") await refreshLocalModels();
      toast({
        title: "Saved locally",
        description: `${saved.name} is kept in this browser. Changes save automatically; use Download for a file you can share or print elsewhere.`,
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
    if (historyPreview) throw new Error("Cancel the history preview before editing.");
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
    if (historyPreview) return;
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
    markAutosaving();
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
      markAutosaved();
    } catch (cause) {
      setAutosaveState("idle");
      const message = cause instanceof Error ? cause.message : "Could not save parameter.";
      setErrorMessage(message);
      toast({ title: "Parameter save failed", description: message, variant: "destructive" });
    }
  };

  const onVersionRestored = (restored: LocalModelRecord) => {
    activeRecordRef.current = restored;
    setActiveRecord(restored);
    setRestoreCount((count) => count + 1);
    if (restored.origin === "upload") void refreshLocalModels();
  };

  const restoreHistoryPreview = async () => {
    if (!activeRecord || !historyPreview || restoringHistoryPreview) return;
    setRestoringHistoryPreview(true);
    try {
      const restored = await restoreProjectSnapshot(
        activeRecord.id,
        historyPreview.snapshot.id,
      );
      setHistoryPreview(null);
      onVersionRestored(restored);
      toast({
        title: "Version restored",
        description: `${restored.name} now matches the previewed version.`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not restore this version.";
      setErrorMessage(message);
      toast({ title: "Could not restore version", description: message, variant: "destructive" });
    } finally {
      setRestoringHistoryPreview(false);
    }
  };

  const savedVariantActions = createSavedVariantActions({
    activeRecord, activeRecordRef,
    saveQueueRef: parameterSaveQueueRef,
    setActiveRecord, refreshLocalModels, toast,
  });

  const {
    isUploading,
    setIsUploading,
    showUrlImport,
    setShowUrlImport,
    urlToImport,
    setUrlToImport,
    githubInspection,
    githubScope,
    setGithubScope,
    githubEntrypoint,
    setGithubEntrypoint,
    urlImportProgress,
    uploadSourceFile,
    resetGithubSelection,
    importSourceUrl,
    showUploadConfirmation,
    dismissUploadConfirmation,
  } = useSourceImport({
    refreshLocalModels,
    openUploadedModel,
    applySharedParameters,
    setErrorMessage,
    setSavedVariantsVisible: revealSavedVariants,
  });

  const closeUrlImport = useCallback(() => {
    setShowUrlImport(false);
    // Return focus to the control that opened the panel: the desktop
    // Import button, or More on mobile where import lives in that menu.
    requestAnimationFrame(() => {
      moreGalleryButtonRef.current?.focus();
    });
  }, [setShowUrlImport]);

  useEffect(() => {
    if (!showUrlImport) return;
    // Focus the URL field once the panel (and any menu that opened it)
    // has settled.
    const frame = requestAnimationFrame(() => urlImportInputRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeUrlImport();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showUrlImport, closeUrlImport]);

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
      removeLocalModel(record.id);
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

  // The address bar follows the open built-in model, so the link is
  // shareable and the browser Back button returns to the gallery.
  const urlSyncReadyRef = useRef(false);
  useEffect(() => {
    if (!urlSyncReadyRef.current) { urlSyncReadyRef.current = true; return; }
    if (activeRecord?.origin === "built-in" && activeRecord.sourceRepositoryId && activeRecord.sourcePath) {
      const link = createViewerModelLink(
        { kind: "library", repositoryId: activeRecord.sourceRepositoryId, path: activeRecord.sourcePath },
        window.location.href,
      );
      if (window.location.href !== link) window.history.pushState(null, "", link);
    } else if (!activeRecord && window.location.search) {
      window.history.pushState(null, "", window.location.pathname);
    }
  }, [activeRecord]);
  useEffect(() => {
    const onPopState = () => {
      if (!window.location.search) {
        forgetOpenModel(window.sessionStorage);
        setHistoryPreview(null);
        setActiveRecord(null);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const backToGallery = () => {
    forgetOpenModel(window.sessionStorage);
    setHistoryPreview(null);
    setSavedVariantsVisible(false);
    setActiveRecord(null);
    setErrorMessage(null);
  };

  const historyPreviewSnapshot =
    historyPreview && historyPreview.modelId === activeRecord?.id
      ? historyPreview.snapshot
      : null;
  const displayProject = historyPreviewSnapshot?.project ?? activeRecord?.project;

  const parameterSource = useMemo(() => {
    if (!displayProject) return "";
    const entrypoint = displayProject.files.find(
      (file) => file.path === displayProject.entrypointPath,
    );
    return entrypoint?.content ?? "";
  }, [displayProject]);
  const parameters = useMemo(() => parseParameters(parameterSource), [parameterSource]);

  // Original parameter values for changed-marking/reset: the baseline
  // captured when the model was first opened, or the untouched base
  // project for built-ins. Undefined means "unknown" — no marking.
  const parameterBaseline = useMemo(() => {
    if (!activeRecord) return undefined;
    if (activeRecord.savedVariants) {
      return activeRecord.savedVariants.originalParameters;
    }
    const baseEntrypoint = activeRecord.baseProject?.files.find(
      (file) => file.path === activeRecord.project.entrypointPath,
    );
    return baseEntrypoint
      ? captureCustomizerValues(baseEntrypoint.content)
      : undefined;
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
    setSavedVariantsVisible(false);
    setActiveRecord(record);
    setChainVisible(false);
    await setLastOpenedLocalModel(record.id);
  };

  if (chainVisible) {
    return <main className="flex h-full min-h-0 flex-col bg-adam-bg-dark p-2 text-adam-text-primary sm:p-4">
      <Suspense fallback={workspaceFallback}>
        <ChainGeneratorPanel config={chainConfig} onConfigChange={setChainConfig} onClose={() => setChainVisible(false)} onOpenPreview={openChainPreview} />
      </Suspense>
    </main>;
  }

  if (activeRecord) {
    const parametersSection = (
      <Suspense fallback={workspaceFallback}>
      <ParametersPanel
        key={`parameters:${activeRecord.id}:${historyPreviewSnapshot?.id ?? "current"}`}
        parameters={parameters}
        source={parameterSource}
        baseline={parameterBaseline}
        readOnly={!!historyPreviewSnapshot}
        onCommit={(next, value) => {
          void changeParameter(next, value);
        }}
        onResetParameter={(parameter, value) => {
          void changeParameter(parameter, value);
        }}
        onResetAll={(changed) => {
          void (async () => {
            for (const { parameter, value } of changed) {
              await changeParameter(parameter, value);
            }
            toast({
              title: "Parameters reset",
              description: `${changed.length} parameter${changed.length === 1 ? "" : "s"} restored to the original values.`,
            });
          })();
        }}
      />
      </Suspense>
    );
    return (
      <main className="flex h-full min-h-0 flex-col bg-adam-bg-dark text-adam-text-primary">
        <header
          data-testid="model-editor-header"
          className="flex shrink-0 flex-row items-center justify-between gap-0.5 border-b border-adam-neutral-700 bg-adam-bg-dark px-1 py-1.5 sm:gap-2 sm:px-3"
        >
          <div className="flex min-w-0 flex-1 items-center gap-0.5 sm:gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-11 w-10 shrink-0 gap-1 sm:w-11 lg:w-auto lg:px-2"
              aria-label="Back to model gallery"
              title="Back to all models"
              onClick={backToGallery}
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden text-xs lg:inline">All models</span>
            </Button>
            <div className="min-w-0 flex-1">
              <p
                data-testid="model-editor-name"
                className="truncate whitespace-nowrap text-sm font-semibold leading-tight"
                title={activeRecord.name}
              >
                {modelDisplayName(activeRecord.name)}
              </p>
              <p
                data-testid="autosave-indicator"
                aria-live="polite"
                className="truncate whitespace-nowrap text-[10px] leading-tight text-adam-neutral-400"
              >
                {autosaveState === "saving"
                  ? "Saving…"
                  : autosaveState === "saved"
                    ? "Saved in this browser ✓"
                    : "Changes save automatically"}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center justify-end gap-0 sm:gap-1">
            {activeRecord.origin === "built-in" && activeRecord.sourceRepositoryId && activeRecord.sourcePath && (
              <Button type="button" variant="outline" size="sm"
                ref={shareButtonRef}
                className="hidden h-11 w-10 shrink-0 gap-1 px-0 sm:inline-flex lg:w-auto lg:px-2"
                disabled={!!historyPreviewSnapshot}
                aria-label="Share model link"
                aria-expanded={shareLink !== null}
                aria-controls="share-link-panel"
                title="Share model link"
                onClick={() => {
                  // The panel shows the link (and states that gradient
                  // settings are not part of it); copying is attempted
                  // there, with the visible link as fallback.
                  setShareLink(createViewerModelLink({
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
                  }));
                }}>
                <Link2 className="h-4 w-4" />
                <span className="hidden lg:inline">Share</span>
              </Button>
            )}
            <span className="hidden sm:contents"><ColorModeToggle /></span>
            <ExperimentalMenu
              fastPreviewEnabled={fastPreviewEnabled}
              onFastPreviewChange={setFastPreviewEnabled}
              sourceMoveEnabled={sourceMoveEnabled}
              onSourceMoveChange={setSourceMoveEnabled}
              outputLimitMiB={outputLimitMiB}
              onOutputLimitChange={setOutputLimitMiB}
              compact
            />
            <DropdownMenu onOpenChange={(open) => { if (!open) setOtherFormatsOpen(false); }}>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  disabled={exportingFormat !== null}
                  data-testid="download-button"
                  className="h-11 min-h-11 shrink-0 gap-1.5 bg-brepia-primary-button px-2.5 text-[11px] font-semibold text-brepia-primary-button-text hover:bg-brepia-primary-button-hover sm:px-3 sm:text-xs"
                  aria-label="Download model file"
                  title={exportingFormat !== null
                    ? "Download in progress…"
                    : exportFormatUnavailableReason("stl") ?? "Download a file for your own printer"}
                >
                  {exportingFormat ? (
                    <ActivityIndicator
                      label={`Exporting ${exportingFormat.toUpperCase()}`}
                      size="sm"
                    />
                  ) : (
                    <Download className="hidden h-4 w-4 sm:block" />
                  )}
                  <span>Download</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-[min(80vh,36rem)] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto">
                <DropdownMenuItem
                  disabled={!exportFormatAvailable("3mf") || exportingFormat !== null}
                  title={exportDisabledReason("3mf") ?? undefined}
                  onSelect={() => void exportModel("3mf")}
                  className="flex min-h-11 flex-col items-start gap-0.5"
                >
                  <span className="font-medium">Download file for printing (.3MF)</span>
                  <span className="text-xs text-adam-neutral-400">
                    {exportDisabledReason("3mf") ?? (gradientThreeMf
                      ? "Physical gradient colors as separate filaments. Opens in most printer programs."
                      : modelColorCount > 0
                      ? `Keeps the model's ${modelColorCount} ${modelColorCount === 1 ? "color" : "colors"}. Opens in most printer programs.`
                      : "Opens in most printer programs.")}
                    {includedPartsSummary(parameters) ? ` ${includedPartsSummary(parameters)}` : ""}
                  </span>
                </DropdownMenuItem>
                <DropdownMenuSeparator className="mx-2" />
                <DropdownMenuItem
                    aria-expanded={otherFormatsOpen}
                    onSelect={(event) => { event.preventDefault(); setOtherFormatsOpen((v) => !v); }}
                  >
                    <span>Other formats / for specific printers</span>
                    <span aria-hidden="true" className={`ml-auto text-adam-neutral-300 transition-transform ${otherFormatsOpen ? "rotate-90" : ""}`}>▸</span>
                  </DropdownMenuItem>
                {otherFormatsOpen && (<>
                <DropdownMenuItem
                  disabled={!exportFormatAvailable("stl") || exportingFormat !== null}
                  title={exportDisabledReason("stl") ?? undefined}
                  onSelect={() => void exportModel("stl")}
                  className="flex min-h-11 flex-col items-start gap-0.5 pl-4"
                >
                  <span className="font-medium">.STL (one color only)</span>
                  <span className="text-xs text-adam-neutral-400">
                    {exportDisabledReason("stl") ?? "Model colors are lost; works in every printer program."}
                  </span>
                </DropdownMenuItem>
                {!gradientThreeMf && (
                  <>
                    <DropdownMenuLabel className="px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-adam-neutral-300">
                      Orca Color
                    </DropdownMenuLabel>
                    {(["orca3mf", "orcaparts3mf"] as const).map((orcaFormat) => {
                      const guidance = printingExportGuidance(orcaFormat, false, modelColorCount > 0);
                      return (
                      <DropdownMenuItem
                        key={orcaFormat}
                        aria-label={orcaFormat === "orca3mf" ? "Orca Color: Single Object" : "Orca Color: Parts"}
                        disabled={!exportFormatAvailable(orcaFormat) || exportingFormat !== null}
                        title={exportDisabledReason(orcaFormat) ?? undefined}
                        onSelect={() => void exportModel(orcaFormat)}
                        className="flex min-h-11 flex-col items-start gap-0.5 pl-4"
                      >
                        <span className="flex items-center gap-2 font-medium">
                          {orcaFormat === "orca3mf" ? "Single Object" : "Parts"}
                        </span>
                        <span className="text-xs text-adam-neutral-400">
                          {exportDisabledReason(orcaFormat) ?? guidance.description}
                        </span>
                      </DropdownMenuItem>
                      );
                    })}
                    <DropdownMenuSeparator className="mx-2" />
                  </>
                )}
                <DropdownMenuLabel className="px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-adam-neutral-300">
                  Snapmaker U1 3MF
                </DropdownMenuLabel>
                {(["0.2", "0.4"] as const).map((nozzle) => (
                  <Fragment key={nozzle}>
                    {(gradientThreeMf ? ["orcaparts3mf"] as const : ["orca3mf", "orcaparts3mf"] as const).map((variant) => (
                      <DropdownMenuItem
                        key={variant}
                        aria-label={"Snapmaker U1: " + nozzle + " mm: " + (gradientThreeMf ? "Gradient" : variant === "orca3mf" ? "Single Object" : "Parts")}
                        disabled={!exportFormatAvailable(variant) || exportingFormat !== null || !!gradientThreeMf && !matchesU1GradientProfile(nozzle, gradientThreeMf)}
                        title={exportDisabledReason(variant) ?? (gradientThreeMf && !matchesU1GradientProfile(nozzle, gradientThreeMf) ? "Match the gradient nozzle and line width to this profile, or use .3MF" : undefined)}
                        onSelect={() => void exportModel(variant, nozzle)}
                        className="flex min-h-11 flex-col items-start gap-0.5 pl-4"
                      >
                        <span className="font-medium">{"U1 " + nozzle + " mm" + (gradientThreeMf ? "" : (" · " + (variant === "orca3mf" ? "Single Object" : "Parts")))}</span>
                        <span className="text-xs text-adam-neutral-400">{exportDisabledReason(variant) ?? (gradientThreeMf && !matchesU1GradientProfile(nozzle, gradientThreeMf) ? "Match gradient nozzle / line width" : gradientThreeMf ? "Physical gradient colors, original layout" : "Model colors kept, original layout")}</span>
                      </DropdownMenuItem>
                    ))}
                  </Fragment>
                ))}
                <DropdownMenuSeparator className="mx-2" />

                    <DropdownMenuItem className="flex min-h-11 flex-col items-start gap-0.5 pl-6"
                      disabled={!exportFormatAvailable("scad") || exportingFormat !== null}
                      title={exportDisabledReason("scad") ?? undefined}
                      onSelect={() => void exportModel("scad")}
                    >
                      <span className="font-medium">.SCAD</span>
                      <span className="whitespace-normal break-words text-xs text-adam-neutral-400">{exportDisabledReason("scad") ?? "Source code — re-open and edit later"}</span>
                    </DropdownMenuItem>
                    {otherExportFormats().map((format) => (
                      <DropdownMenuItem className="flex min-h-11 flex-col items-start gap-0.5 pl-6"
                        key={format.id}
                        disabled={!exportFormatAvailable(format.id) || exportingFormat !== null}
                        title={exportDisabledReason(format.id) ?? undefined}
                        onSelect={() => void exportModel(format.id)}
                      >
                        <span className="font-medium">{format.label}</span>
                        <span className="whitespace-normal break-words text-xs text-adam-neutral-400">
                          {exportDisabledReason(format.id) ?? format.description}
                        </span>
                      </DropdownMenuItem>
                    ))}
                                  </>)}
              </DropdownMenuContent>
            </DropdownMenu>
            {getPrintServices().length === 1 ? (
              <Button
                type="button"
                size="sm"
                disabled={!exportFormatAvailable("3mf") || exportingFormat !== null || orderingPrintServiceId !== null}
                aria-label="Order print"
                title={exportDisabledReason("3mf") ?? "Order a print of this model"}
                variant="outline"
                data-testid="order-print-button"
                className="h-11 min-h-11 shrink-0 gap-1.5 px-2 text-[11px] text-adam-neutral-300 sm:px-3 sm:text-xs"
                onClick={() => setPendingPrintService(getPrintServices()[0])}
              >
                <span className="whitespace-nowrap"><span className="sm:hidden">Order</span><span className="hidden sm:inline">Order print</span></span>
              </Button>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!exportFormatAvailable("3mf") || exportingFormat !== null || orderingPrintServiceId !== null}
                    aria-label="Order print"
                title={exportDisabledReason("3mf") ?? "Order a print of this model"}
                    variant="outline"
                data-testid="order-print-button"
                className="h-11 min-h-11 shrink-0 gap-1.5 px-2 text-[11px] text-adam-neutral-300 sm:px-3 sm:text-xs"
                  >
                    <span className="whitespace-nowrap"><span className="sm:hidden">Order</span><span className="hidden sm:inline">Order print</span></span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-1.5rem)]">
                  {getPrintServices().map((service) => (
                    <DropdownMenuItem
                      key={service.id}
                      aria-label={`Order print from ${service.name}`}
                      onSelect={() => setPendingPrintService(service)}
                      className="flex min-h-11 flex-col items-start gap-0.5"
                    >
                      <span className="font-medium">{service.name}</span>
                      <span className="whitespace-normal break-words text-xs text-adam-neutral-400">{service.description}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="More editor actions"
                  title="More actions"
                  className="h-11 w-11 shrink-0 text-adam-neutral-300"
                >
                  <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-1rem)]">
                {activeRecord.origin === "built-in" && activeRecord.sourceRepositoryId && activeRecord.sourcePath && (
                  <DropdownMenuItem
                    className="min-h-11 gap-2 sm:hidden"
                    disabled={!!historyPreviewSnapshot}
                    onSelect={() => {
                      setShareLink(createViewerModelLink({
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
                      }));
                    }}
                  >
                    <Link2 className="h-4 w-4" aria-hidden="true" /> Share model link
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  className="min-h-11 gap-2"
                  disabled={!!historyPreviewSnapshot}
                  onSelect={() => void saveActiveRecord()}
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Save locally<span className="block text-xs text-adam-neutral-400">Changes already save automatically; this keeps a named copy in this browser. Download gives you a file.</span></span>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="min-h-11">
                  <a href="https://github.com/weaf/brepia_viewer" target="_blank" rel="noopener noreferrer">
                    GitHub repository
                  </a>
                </DropdownMenuItem>
                <DropdownMenuSeparator className="mx-2" />
                <DropdownMenuLabel className="px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-brepia-danger">
                  Danger zone
                </DropdownMenuLabel>
                <DropdownMenuItem
                  onSelect={() => void clearViewerData()}
                  title="Clear local data (requires confirmation)"
                  className="min-h-11 gap-2 text-brepia-danger focus:bg-brepia-danger/15 focus:text-brepia-danger"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" /> Clear local data
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {shareLink !== null && (
          <ShareLinkPanel url={shareLink} onClose={closeShareLink} />
        )}

        {printServiceFallback !== null && (
          <Suspense fallback={null}>
          <PrintServiceFallbackPanel
            service={printServiceFallback.service}
            filename={printServiceFallback.filename}
            reason={printServiceFallback.reason}
            onDownload={() => void downloadPrintServiceFallback()}
            onClose={dismissPrintServiceFallback}
          />
          </Suspense>
        )}

        {pendingPrintService !== null && (
          <Suspense fallback={null}>
          <OrderPrintConfirmDialog
          service={pendingPrintService}
          modelName={modelDisplayName(activeRecord.name)}
          dimensionsMm={modelDimensionsMm}
          colorCount={modelColorCount}
          includedParts={includedPartsSummary(parameters)}
          changedSettings={changedSettingsSummary(parameters, parameterBaseline, (parameter) =>
            typeof parameter.value === "number"
              ? formatParameterValue(parameter, parameter.value)
              : typeof parameter.value === "boolean"
                ? parameter.value ? "On" : "Off"
                : Array.isArray(parameter.value)
                  ? parameter.value.join(", ")
                  : /text|message|name|words/i.test(`${parameter.name} ${parameter.displayName}`) ? translateKnownText(String(parameter.value)) : humanizeEnumChoice(String(parameter.value)),
          )}
          onCancel={() => setPendingPrintService(null)}
          onConfirm={(service) => {
            setPendingPrintService(null);
            void orderPrint(service);
          }}
          />
          </Suspense>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mx-4 mt-3 flex items-start gap-2 rounded-md border border-red-500/30 bg-brepia-danger/15 px-3 py-2 text-xs text-brepia-danger sm:mx-6"
          >
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            {errorMessage}
          </div>
        )}

        {historyPreviewSnapshot && (
          <Suspense fallback={null}>
          <HistoryPreviewBanner
            snapshot={historyPreviewSnapshot}
            restoring={restoringHistoryPreview}
            onRestore={() => void restoreHistoryPreview()}
            onCancel={() => setHistoryPreview(null)}
          />
          </Suspense>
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
            project={displayProject ?? activeRecord.project}
            assets={activeRecord.assetBlobs}
            experimentalEnabled={true}
            experimentalFastPreview={fastPreviewEnabled}
            outputLimitMiB={outputLimitMiB}
            gradientEnabled={gradientEnabled}
            gradientActive={gradientActive}
            gradientControlsHost={gradientControlsHost}
            infoControlsHost={infoControlsHost}
            onInfoWarningCountChange={setInfoWarningCount}
            sourceMoveEnabled={sourceMoveEnabled}
            onApplySourceMove={saveProjectFile}
            onExportStateChange={handlePreviewExportStateChange}
            fitKey={historyPreviewSnapshot ? `history:${historyPreviewSnapshot.id}` : "current"}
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
                  const tabs: readonly ('source' | 'gradient' | 'info')[] = ['source', 'gradient', 'info'];
                  const current = tabs.indexOf(controlTab);
                  const next = event.key === 'Home' ? 'source' : event.key === 'End' ? tabs[tabs.length - 1]
                    : tabs[(current + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
                  selectControlTab(next);
                  document.getElementById(`model-${next}-tab`)?.focus();
                }}>
                {(['source', 'gradient'] as const).map(tab => <button key={tab} id={`model-${tab}-tab`}
                  type="button" role="tab" aria-selected={controlTab === tab} aria-controls={`model-${tab}-panel`}
                  aria-label={tab === 'source' ? 'Customize' : 'Color gradient (advanced)'}
                  tabIndex={controlTab === tab ? 0 : -1} onClick={() => selectControlTab(tab)}
                  className={cn("min-h-11 whitespace-nowrap rounded-md px-2 py-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue", controlTab === tab ? "bg-adam-blue/20 text-adam-text-primary" : "text-adam-neutral-300 hover:bg-adam-neutral-800")}>
                  {tab === 'source' ? 'Customize' : <><span className="sm:hidden">Colors</span><span className="hidden sm:inline">Color gradient (advanced)</span></>}
                </button>)}
                <ModelInfoTab selected={controlTab === 'info'} warningCount={infoWarningCount}
                  tabIndex={controlTab === 'info' ? 0 : -1} onSelect={() => selectControlTab('info')} />
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {controlTab === 'source' && <button
                  type="button"
                  aria-label={savedVariantsVisible ? "Hide saved variants" : "Show saved variants"}
                  aria-pressed={savedVariantsVisible}
                  aria-expanded={savedVariantsVisible}
                  aria-controls="saved-variants-panel"
                  title={savedVariantsVisible ? "Hide Saved variants panel" : "Show Saved variants panel"}
                  onClick={() => setSavedVariantsVisible(value => !value)}
                  className={cn(
                    "inline-flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-0 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue lg:w-auto lg:px-2",
                    savedVariantsVisible
                      ? "bg-adam-blue/20 text-adam-text-primary"
                      : "text-adam-neutral-300 hover:bg-adam-neutral-800",
                  )}
                >
                  <Bookmark className="h-4 w-4" />
                  <span className="hidden lg:inline">Presets</span>
                </button>}
                {controlTab === 'source' && <button
                  type="button"
                  aria-label={versionHistoryVisible ? "Hide version history" : "Show version history"}
                  aria-pressed={versionHistoryVisible}
                  aria-expanded={versionHistoryVisible}
                  aria-controls="version-history-panel"
                  title={versionHistoryVisible ? "Hide Version history panel" : "Show Version history panel"}
                  onClick={() => setVersionHistoryVisible(value => !value)}
                  className={cn(
                    "inline-flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-0 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue lg:w-auto lg:px-2",
                    versionHistoryVisible
                      ? "bg-adam-blue/20 text-adam-text-primary"
                      : "text-adam-neutral-300 hover:bg-adam-neutral-800",
                  )}
                >
                  <History className="h-4 w-4" />
                  <span className="hidden lg:inline">History</span>
                </button>}
                {controlTab === 'source' && <button
                  type="button"
                  aria-label={projectFilesVisible ? "Hide project files and code" : "Show project files and code"}
                  aria-pressed={projectFilesVisible}
                  aria-expanded={projectFilesVisible}
                  aria-controls="project-files-panel"
                  title={projectFilesVisible ? "Hide Project files and code panel" : "Show Project files and code panel"}
                  onClick={() => setProjectFilesVisible(value => !value)}
                  className={cn(
                    "inline-flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-0 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue lg:w-auto lg:px-2",
                    projectFilesVisible
                      ? "bg-adam-blue/20 text-adam-text-primary"
                      : "text-adam-neutral-300 hover:bg-adam-neutral-800",
                  )}
                >
                  <Code2 className="h-4 w-4" />
                  <span className="hidden lg:inline">Files &amp; code</span>
                </button>}
                <button
                    type="button"
                    aria-label={layoutLocked ? "Unlock viewer and parameters layout" : "Lock viewer and parameters layout"}
                  aria-pressed={layoutLocked}
                  title={layoutLocked ? "Return to normal page scrolling" : "Keep the 3D viewer visible while scrolling parameters"}
                  onClick={toggleLayoutLocked}
                  className={cn(
                    "inline-flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-md px-0 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue lg:w-auto lg:px-2",
                    layoutLocked
                      ? "bg-adam-blue/20 text-adam-text-primary"
                      : "text-adam-neutral-300 hover:bg-adam-neutral-800",
                  )}
                >
                  {layoutLocked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                  <span className="hidden lg:inline">{layoutLocked ? "Scroll locked" : "Scroll on"}</span>
                </button>
              </div>
            </div>
            <div
              id="model-source-panel" role="tabpanel"
              aria-labelledby="model-source-tab"
              hidden={controlTab !== 'source'}
              data-testid="model-parameters-scroll"
              className={cn(
                "min-h-0 flex-1 overflow-y-auto",
                controlTab !== 'source' && "hidden",
                layoutLocked && "overscroll-contain touch-pan-y",
              )}
            >
              {parametersSection}
              {projectFilesVisible && (
                <div id="project-files-panel" className="border-t border-adam-neutral-700">
                <Suspense fallback={workspaceFallback}>
                <ProjectFilesEditor
                  key={`local:${activeRecord.id}:${activeRecord.project.files.length}:${restoreCount}`}
                  project={activeRecord.project}
                  onSaveFile={saveProjectFile}
                  onEditorOpen={dismissUploadConfirmation}
                />
                </Suspense>
                </div>
              )}
              {savedVariantsVisible && !historyPreviewSnapshot && (
                <Suspense fallback={null}>
                <SavedVariantsPanel
                  key={`variants:${activeRecord.id}`}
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
                </Suspense>
              )}
              {versionHistoryVisible && (
                <Suspense fallback={null}>
                <VersionHistoryPanel
                  key={`history:${activeRecord.id}`}
                  record={activeRecord}
                  previewSnapshotId={historyPreviewSnapshot?.id ?? null}
                  onPreviewChange={(snapshot) =>
                    setHistoryPreview(
                      snapshot ? { modelId: activeRecord.id, snapshot } : null,
                    )
                  }
                  onRestored={onVersionRestored}
                />
                </Suspense>
              )}
            </div>
            <div ref={setGradientControlsHost} id="model-gradient-panel" role="tabpanel"
              aria-labelledby="model-gradient-tab" hidden={!gradientActive}
              className={cn("min-h-0 flex-1 overflow-y-auto", !gradientActive && "hidden", layoutLocked && "overscroll-contain touch-pan-y")} />
            <div ref={setInfoControlsHost} id="model-info-panel" role="tabpanel"
              aria-labelledby="model-info-tab" hidden={controlTab !== 'info'}
              className={cn("min-h-0 flex-1 overflow-y-auto", controlTab !== 'info' && "hidden", layoutLocked && "overscroll-contain touch-pan-y")} />
          </aside>
        </div>
      </main>
    );
  }

  // Recently opened lives behind the clock icon next to More (hidden while
  // searching/filtering, as the old chip row was), so the gallery starts
  // with the models. Entries that no longer resolve are dropped.
  const recentMenuEntries = !search && repositoryFilter === "all"
    ? recentModels.flatMap((entry) => {
        if (entry.kind === "upload") {
          const record = localModels.find((model) => model.id === entry.id);
          return record
            ? [{ key: recentModelKey(entry), name: entry.name, open: () => openUploadedModel(record) }]
            : [];
        }
        const builtIn = builtIns.find(
          (model) => model.repositoryId === entry.repositoryId && model.path === entry.path,
        );
        return builtIn
          ? [{ key: recentModelKey(entry), name: entry.name, open: () => void openBuiltInAndRecord(builtIn) }]
          : [];
      })
    : [];

  return (
    <main
      className="relative h-full min-h-0 overflow-auto bg-adam-bg-dark text-adam-text-primary"
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepthRef.current += 1;
        setIsDraggingFiles(true);
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDragLeave={() => {
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDraggingFiles(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        dragDepthRef.current = 0;
        setIsDraggingFiles(false);
        if (isUploading) return;
        void collectDroppedFiles(event.dataTransfer)
          .then((files) => onChooseFiles(files))
          .catch(() => {
            setErrorMessage("Could not read the dropped files.");
          });
      }}
    >
      {isDraggingFiles && (
        <div
          role="status"
          className="pointer-events-none fixed inset-4 z-50 flex items-center justify-center border-2 border-dashed border-adam-blue bg-brepia-overlay/70 text-center"
        >
          <p className="px-6 text-lg font-semibold">
            Drop a .scad file or project folder to import
          </p>
        </div>
      )}
      <section className="mx-auto w-full max-w-[1440px] px-4 pb-16 pt-4 sm:px-8 sm:pt-10">
        <header className="flex flex-col justify-between gap-3 border-b border-adam-neutral-700 bg-adam-bg-dark pb-4 sm:flex-row sm:items-end sm:gap-6 sm:pb-7">
          <div className="max-w-2xl">
            <p className="mb-2 hidden font-mono text-[10px] uppercase tracking-[0.2em] text-adam-neutral-400 sm:block">
              Brepia-viewer / model library
            </p>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-4xl">
              Model gallery
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-adam-neutral-400">
              Pick a model and make it yours — no sign-in needed.
            </p>
            {storageStatus?.nearQuota && storageStatus.usageBytes !== null && (
              <p className="mt-1 break-words text-[11px] leading-relaxed text-adam-neutral-400 sm:mt-2 sm:text-xs" data-testid="storage-status">
                This browser is almost out of space for your saved models
                ({formatStorageBytes(storageStatus.usageBytes)} used).
                {storageStatus.nearQuota && (
                  <>
                    {" "}
                    <span className="text-brepia-warning">Download a backup so nothing is lost.</span>{" "}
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
              className="mt-3 hidden min-h-9 items-center text-xs font-medium sm:inline-flex text-adam-neutral-200 underline underline-offset-4 hover:text-adam-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
            >
              How the OpenSCAD editor works
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ColorModeToggle />
            <ExperimentalMenu
              fastPreviewEnabled={fastPreviewEnabled}
              onFastPreviewChange={setFastPreviewEnabled}
              sourceMoveEnabled={sourceMoveEnabled}
              onSourceMoveChange={setSourceMoveEnabled}
              outputLimitMiB={outputLimitMiB}
              onOutputLimitChange={setOutputLimitMiB}
            />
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
              variant="ghost"
              className="gap-2 text-adam-neutral-300"
            >
              {isUploading ? (
                <ActivityIndicator label="Uploading model" size="sm" />
              ) : (
                <FileUp className="h-4 w-4" />
              )}
              Upload model
            </Button>
            <RecentModelsMenu entries={recentMenuEntries} disabled={isOpeningModel} />
            {(
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline" ref={moreGalleryButtonRef} className="h-11 gap-2 border-adam-neutral-700" aria-label="More gallery actions">
                    <MoreHorizontal className="h-4 w-4" /> More
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-1rem)]">
                  <DropdownMenuItem disabled={isUploading} onSelect={() => folderInputRef.current?.click()}>
                    <FolderOpen className="h-4 w-4" /> Upload folder
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={isUploading} onSelect={() => { resetGithubSelection(); setShowUrlImport((value) => !value); }}>
                    <Link2 className="h-4 w-4" /> Import from URL
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={isBackupBusy || isUploading || isLoadingGallery} onSelect={() => void downloadProjectBackup()}>
                    <Download className="h-4 w-4" /> Download backup (.zip)
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={isBackupBusy || isUploading || isLoadingGallery} onSelect={() => backupInputRef.current?.click()}>
                    <Download className="h-4 w-4" /> Restore backup (.zip)
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <a href="https://github.com/weaf/brepia_viewer" target="_blank" rel="noopener noreferrer">GitHub repository</a>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="mx-2" />
                  <DropdownMenuLabel className="px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-brepia-danger">
                    Danger zone
                  </DropdownMenuLabel>
                  <DropdownMenuItem
                    disabled={isLoadingGallery}
                    onSelect={() => void clearViewerData()}
                    title="Clear local data (requires confirmation)"
                    className="min-h-11 gap-2 text-brepia-danger focus:bg-brepia-danger/15 focus:text-brepia-danger"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" /> Clear local data
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </header>

        <OnboardingCard />

        {showUrlImport && (
          <form
            id="url-import-panel"
            onSubmit={(event) => { event.preventDefault(); void importSourceUrl(); }}
            className="mt-4 rounded-lg border border-adam-neutral-700 p-3"
          >
            <label htmlFor="url-scad-import" className="mb-2 block text-sm font-medium">
              OpenSCAD file, folder or GitHub repository URL
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                ref={urlImportInputRef}
                id="url-scad-import"
                type="url"
                value={urlToImport}
                onChange={(event) => {
                  setUrlToImport(event.target.value);
                  resetGithubSelection();
                }}
                placeholder="https://github.com/owner/repository/tree/main"
                aria-label="OpenSCAD file or GitHub project URL"
                className="!border-adam-neutral-500 hover:!border-adam-neutral-400 focus:!border-adam-blue focus:!ring-2 focus:!ring-adam-blue"
                disabled={isUploading}
                required
              />
              <Button type="submit" disabled={isUploading || !urlToImport.trim()}>
                {isUploading ? "Importing…" : githubInspection ? "Import selected project" : "Continue"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="border-adam-neutral-700"
                aria-label="Cancel import"
                onClick={closeUrlImport}
              >
                Cancel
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
            className="mt-5 flex items-start gap-2 rounded-md border border-red-500/30 bg-brepia-danger/15 px-3 py-2 text-xs text-brepia-danger"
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

        <div className="mt-3 flex flex-col gap-2 border-b border-adam-neutral-700 pb-3 sm:mt-6 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:pb-4">
          <div className="w-full sm:max-w-sm">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-adam-neutral-400" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search models, e.g. sign"
                className="h-11 border-adam-neutral-700 bg-adam-background-1 pl-9 pr-11 text-sm"
                aria-label="Search models"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear model search"
                  onClick={() => setSearch("")}
                  className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-adam-neutral-300 hover:text-adam-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </label>
            {search.trim() && (
              <p role="status" className="mt-1.5 text-[11px] text-adam-neutral-400">
                {filteredBuiltIns.length + filteredUploads.length}{" "}
                {filteredBuiltIns.length + filteredUploads.length === 1
                  ? "model matches"
                  : "models match"}{" "}
                “{search.trim()}”
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-adam-neutral-400">
            <label className="flex items-center gap-2">
              <span className="sr-only sm:not-sr-only">Library</span>
              <select
                aria-label="Filter models by library"
                value={repositoryFilter}
                onChange={(event) => setRepositoryFilter(event.target.value)}
                className="brepia-select h-10 max-w-[200px] rounded-md border border-adam-neutral-700 bg-adam-background-1 px-2 text-xs text-adam-text-primary"
              >
                <option value="all">All models</option>
                <option value="uploads">Uploaded models</option>
                {getModelRepositories().map((source) => (
                  <option key={source.id} value={source.id}>{source.label}</option>
                ))}
              </select>
            </label>
            {categories.length > 1 && (
              <label className="flex items-center gap-2">
                <span className="sr-only sm:not-sr-only">Category</span>
                <select
                  aria-label="Filter models by category"
                  value={categoryFilter}
                  onChange={(event) => setCategoryFilter(event.target.value)}
                  className="brepia-select h-10 max-w-[200px] rounded-md border border-adam-neutral-700 bg-adam-background-1 px-2 text-xs text-adam-text-primary"
                >
                  <option value="all">All categories</option>
                  {categories.map((category) => (
                    <option key={category} value={category}>{category}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex min-h-10 items-center gap-2 text-xs text-adam-neutral-300">
              <input type="checkbox" checked={showBeta} onChange={(event) => setShowBeta(event.target.checked)} className="h-4 w-4" />
              Show beta / experimental
            </label>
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
              <span className="hidden sm:inline">Reload built-in models</span><span className="sm:hidden">Reload</span>
            </Button>
            <GalleryDensityToggle density={galleryDensity} onChange={changeGalleryDensity} />
          </div>
        </div>

        {isBuiltInSnapshot && !isLoadingGallery && (
          <p
            role="status"
            className="mt-3 flex items-start gap-2 rounded-md border border-amber-500/30 bg-brepia-warning/10 px-3 py-2 text-xs text-brepia-warning-soft"
          >
            <Clock3 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              GitHub could not be reached for the model list, so this is the
              catalog snapshot built into the app
              {builtInsUpdatedAt !== null
                ? ` from ${new Date(builtInsUpdatedAt).toLocaleDateString("en-US")}`
                : ""}
              . Models still open normally, but newer ones may be missing
              until the catalog can be fetched again.
            </span>
          </p>
        )}

        {isLoadingGallery ? (
          <div className="flex min-h-64 flex-col items-center justify-center gap-3" role="status">
            <ActivityIndicator label="Loading models" size="lg" />
            <p className="text-sm text-adam-neutral-300">Loading models…</p>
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
                  <span className="text-[10px] text-adam-neutral-400">
                    Saved in this browser
                  </span>
                </div>
                <div data-gallery-density={galleryDensity} className={compactGallery
                    ? "grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4"
                    : "grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"}>
                  {filteredUploads.map((record) => (
                    <article
                      key={record.id}
                      data-gallery-model-id={record.id}
                      className={cn(
                        "brepia-card group relative flex flex-col justify-between border border-adam-neutral-700 bg-adam-background-1 transition-colors hover:border-adam-neutral-500",
                        compactGallery ? "p-2.5" : "min-h-36 p-4",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => openUploadedModel(record)}
                        className="absolute inset-0 z-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
                        aria-label={`Open ${record.name}`}
                      />
                      <ModelThumbnail
                        name={record.name}
                        url={thumbnails[record.id]?.revision === record.updatedAt ? thumbnails[record.id].url : undefined}
                        stale={thumbnails[record.id]?.stale}
                        status={thumbnailStatus[record.id]}
                        onError={() => invalidateThumbnail(record.id)}
                        className={cn("pointer-events-none relative z-[1]", compactGallery ? "mb-2.5" : "mb-4")}
                      />
                      <div className="pointer-events-none relative z-[1] flex items-start justify-between gap-3">
                        <div className="flex min-w-0 gap-3">
                          <Box className="mt-0.5 h-4 w-4 shrink-0 text-adam-neutral-300" />
                          <div className="min-w-0">
                            <h3 className="break-words text-sm font-medium leading-snug">
                              {record.name}
                            </h3>
                            <p className="mt-1 font-mono text-[10px] leading-snug text-adam-neutral-400">
                              <FilePathText path={record.project.entrypointPath} />
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="pointer-events-auto relative z-20 -mr-2 -mt-2 rounded p-2 text-adam-neutral-400 transition-colors hover:bg-brepia-danger/15 hover:text-brepia-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                          aria-label={`Remove ${record.name}`}
                          title="Remove uploaded model"
                          onClick={() => void deleteUpload(record)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <div className={cn("relative z-[1] flex items-center justify-between text-[10px] text-adam-neutral-400 pointer-events-none", compactGallery ? "mt-2.5" : "mt-5")}>
                        <span>
                          {record.project.files.length} source{" "}
                          {record.project.files.length === 1 ? "file" : "files"}
                          {record.project.assets?.length
                            ? ` · ${record.project.assets.length} assets`
                            : ""}
                          {record.savedVariants &&
                          Object.keys(record.savedVariants.originalParameters).length > 0
                            ? ` · ${Object.keys(record.savedVariants.originalParameters).length} parameters`
                            : ""}
                          {record.savedVariants &&
                          Object.keys(record.savedVariants.parameterSets).length > 0
                            ? ` · ${Object.keys(record.savedVariants.parameterSets).length} saved ${Object.keys(record.savedVariants.parameterSets).length === 1 ? "variant" : "variants"}`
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

            {repositoryFilter !== "uploads" && !search && categoryFilter === "all" && builtIns.some(isGoodFirstModel) && (
              <section className="mt-7" aria-labelledby="good-first-title">
                <h2 id="good-first-title" className="mb-1 text-sm font-semibold">Good first models</h2>
                <p className="mb-3 text-xs text-adam-neutral-400">Easy wins for a first try — change the words or size, then download.</p>
                <div className="flex flex-wrap gap-2">
                  {builtIns.filter(isGoodFirstModel).slice(0, 5).map((entry) => (
                    <button key={entry.repositoryId + ":" + entry.path} type="button" disabled={isOpeningModel}
                      onClick={() => void openBuiltInAndRecord(entry)}
                      className="min-h-11 rounded-full border border-adam-neutral-600 px-4 text-sm font-medium text-adam-text-primary transition-colors hover:border-adam-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue disabled:opacity-60">
                      {modelDisplayName(entry.name)}
                    </button>
                  ))}
                </div>
              </section>
            )}
            {repositoryFilter !== "uploads" && (
            <section id="built-in-models" className="mt-8 scroll-mt-4" aria-labelledby="builtins-title">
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
                <div data-gallery-density={galleryDensity} className={compactGallery
                    ? "grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4"
                    : "grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"}>
                  {builtInGalleryCards.map((item) => {
                    if (item.kind === "folder") {
                      const previewId = builtInModelRecordId(item.representative.path, item.repositoryId);
                      return (
                        <BuiltInFolderCard
                          key={item.key}
                          card={item}
                          repositoryLabel={getModelRepositories().find((source) => source.id === item.repositoryId)?.label ?? "Built-in models"}
                          thumbnailUrl={thumbnails[previewId]?.revision === (item.representative.thumbnailRevision ?? item.representative.sha) ? thumbnails[previewId]?.url : undefined}
                          thumbnailStale={thumbnails[previewId]?.stale}
                          thumbnailStatus={thumbnailStatus[previewId]}
                          onThumbnailError={() => invalidateThumbnail(previewId)}
                          disabled={isOpeningModel}
                          compact={compactGallery}
                          onOpen={openBuiltInAndRecord}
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
                        onClick={() => void openBuiltInAndRecord(entry)}
                        disabled={isOpeningModel}
                        data-gallery-model-id={builtInModelRecordId(
                          entry.path,
                          entry.repositoryId,
                        )}
                        className={cn(
                            "brepia-card group flex flex-col justify-between border border-adam-neutral-700 bg-adam-background-1 text-left transition-colors hover:border-adam-neutral-500 hover:bg-adam-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue disabled:opacity-60",
                            compactGallery ? "p-2.5" : "min-h-64 p-4",
                          )}
                      >
                        <ModelThumbnail
                          name={modelDisplayName(entry.name)}
                          url={thumbnails[builtInModelRecordId(entry.path, entry.repositoryId)]?.revision === (entry.thumbnailRevision ?? entry.sha) ? thumbnails[builtInModelRecordId(entry.path, entry.repositoryId)].url : undefined}
                          stale={thumbnails[builtInModelRecordId(entry.path, entry.repositoryId)]?.stale}
                          status={thumbnailStatus[builtInModelRecordId(entry.path, entry.repositoryId)]}
                          onError={() => invalidateThumbnail(builtInModelRecordId(entry.path, entry.repositoryId))}
                          className={compactGallery ? "mb-2.5" : "mb-4"}
                        />
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 gap-3">
                            <Box className="mt-0.5 h-4 w-4 shrink-0 text-adam-neutral-300" />
                            <div className="min-w-0">
                              <h3 className="break-words text-sm font-medium leading-snug">
                                {modelDisplayName(entry.name)}
                              </h3>
                              <p className="mt-1 break-words text-[11px] leading-snug text-adam-neutral-300">
                                {modelPurpose(entry)}
                              </p>
                              <p className="mt-0.5 break-words text-[11px] leading-snug text-adam-neutral-400">
                                {modelWhatYouCanChange(entry)}
                                {estimateSummary[`${entry.repositoryId}:${entry.path}`] ? ` · ${estimateSummary[`${entry.repositoryId}:${entry.path}`]}` : ""}
                              </p>
                              <p className="mt-1.5 flex flex-wrap gap-1">
                                {entry.presetPath && (
                                  <span className="rounded-full bg-adam-blue/20 px-2 py-0.5 text-[10px] font-medium text-adam-text-primary">
                                    Presets included
                                  </span>
                                )}
                              </p>
                            </div>
                          </div>
                        </div>
                        <div className={cn("flex items-start justify-between gap-2 text-[10px] text-adam-neutral-400", compactGallery ? "mt-2.5" : "mt-5")}>
                          <span>Tap to customize</span>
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
                  {builtIns.length > 0 && (search || repositoryFilter !== "all" || categoryFilter !== "all") && (
                    <Button
                      type="button"
                      variant="outline"
                      className="mt-4 border-adam-neutral-700"
                      onClick={() => {
                        setSearch("");
                        setRepositoryFilter("all");
                        setCategoryFilter("all");
                      }}
                    >
                      Clear search and filters
                    </Button>
                  )}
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
              <div className="mt-8 flex flex-col items-center gap-3 text-center">
                <p className="text-xs text-adam-neutral-400">
                  Upload a .scad file or an entire OpenSCAD project folder to add
                  your own model — or drop it anywhere on this page.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isUploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="gap-2 border-adam-neutral-700"
                >
                  <FileUp className="h-4 w-4" /> Upload model
                </Button>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}
