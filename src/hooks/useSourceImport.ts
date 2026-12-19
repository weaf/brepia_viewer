import { useEffect, useRef, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { fetchScadSourceFromUrl } from "@/lib/scadUrlImport";
import { parseViewerModelLink, type LinkParameterValue } from "@/lib/modelDeepLinks";
import {
  inspectGithubScadUrl,
  downloadGithubScadProject,
  getGithubScadSelection,
  isGithubRepositoryUrl,
  type GithubScadInspection,
} from "@/lib/githubScadImport";
import { readScadImportFile } from "@/lib/scadImport";
import {
  createUploadedModel,
  type LocalModelRecord,
} from "@/services/localModelLibrary";
import { normalizeOpenScadProject } from "@shared/openScadProject";

export const supportedSourceFile = /\.scad(?:\.txt)?$/i;

/**
 * URL/GitHub source import: the import form state, GitHub repository
 * inspection and selection, the one-shot URL deep link, and the shared
 * upload-confirmation toast. File/folder uploads stay in the view but
 * reuse uploadSourceFile, isUploading and the confirmation helpers.
 * Extracted from ModelGalleryView; behaviour is unchanged.
 */
export function useSourceImport({
  refreshLocalModels,
  openUploadedModel,
  applySharedParameters,
  setErrorMessage,
  setSavedVariantsVisible,
}: {
  refreshLocalModels: () => Promise<void>;
  openUploadedModel: (record: LocalModelRecord) => void;
  applySharedParameters: (
    record: LocalModelRecord,
    values?: Record<string, LinkParameterValue>,
  ) => Promise<LocalModelRecord>;
  setErrorMessage: (message: string | null) => void;
  setSavedVariantsVisible: (visible: boolean) => void;
}) {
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
  const deepLinkHandledRef = useRef(false);
  const [isUploading, setIsUploading] = useState(false);
  const [showUrlImport, setShowUrlImport] = useState(false);
  const [urlToImport, setUrlToImport] = useState("");
  const [githubInspection, setGithubInspection] = useState<GithubScadInspection | null>(null);
  const [githubScope, setGithubScope] = useState("");
  const [githubEntrypoint, setGithubEntrypoint] = useState("");
  const [urlImportProgress, setUrlImportProgress] = useState<string | null>(null);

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
  // This is an intentional one-shot deep-link bootstrap, not a reactive
  // import, so the dependency list is deliberately empty.
  }, []);

  return {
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
  };
}
