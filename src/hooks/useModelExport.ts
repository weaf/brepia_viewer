import { useCallback, useState } from "react";
import type { LocalOpenScadPreviewExportState } from "@/components/viewer/LocalOpenScadPreview";
import type { PrintServiceFallbackReason } from "@/components/viewer/PrintServiceFallbackPanel";
import type { PrintService } from "@/config/printServices";
import { useToast } from "@/hooks/use-toast";
import { createViewerModelLink } from "@/lib/modelDeepLinks";
import { loadPreSlicedEstimate } from "@/lib/preSlicedEstimate";
import { createPrintServiceHandoffSession } from "@/lib/printServiceHandoff";
import { isThreeMfFormat } from "@/lib/gradient/gradientDownload";
import {
  OPENSCAD_EXPORT_FORMATS,
  type EnabledOpenScadExportFormat,
} from "@/lib/openScadExportFormats";
import type { LocalModelRecord } from "@/services/localModelLibrary";
import { downloadFile } from "@/utils/downloadUtils";
import { getSafeFilename } from "@/utils/file-utils";
import { getOrcaPartsExportOutcome } from "@/utils/orcaSplitSafeThreeMf";
import {
  adaptOrca3mfToSnapmakerU1,
  matchesU1GradientProfile,
  type SnapmakerU1Nozzle,
} from "@/utils/snapmakerU1ThreeMf";

export type ModelExportFormat = "scad" | EnabledOpenScadExportFormat;

/** Manual "Order print" fallback: download this file, upload it there. */
export interface PrintServiceFallback {
  service: PrintService;
  filename: string;
  mimeType: string;
  blob: Blob;
  reason: PrintServiceFallbackReason;
}

/**
 * Export-menu state and actions for the active model.
 * This is the single 3MF export route: the gradient archive is only
 * reachable through here, never through a GradientPanel download button.
 * Extracted from ModelGalleryView; behaviour is unchanged.
 */
export function useModelExport({
  activeRecord,
  gradientEnabled,
  historyPreviewing = false,
}: {
  activeRecord: LocalModelRecord | null;
  gradientEnabled: boolean;
  /** A history version is previewed; export stays with the current model. */
  historyPreviewing?: boolean;
}) {
  const { toast } = useToast();
  const [previewExportState, setPreviewExportState] =
    useState<LocalOpenScadPreviewExportState | null>(null);
  const [exportingFormat, setExportingFormat] =
    useState<ModelExportFormat | null>(null);
  const [orderingPrintServiceId, setOrderingPrintServiceId] =
    useState<string | null>(null);
  const [printServiceFallback, setPrintServiceFallback] =
    useState<PrintServiceFallback | null>(null);

  const handlePreviewExportStateChange = useCallback(
    (state: LocalOpenScadPreviewExportState) => setPreviewExportState(state),
    [],
  );

  const gradientThreeMf=gradientEnabled&&previewExportState?.project===activeRecord?.project?previewExportState?.gradientThreeMf??null:null;
  const modelColorCount=previewExportState?.project===activeRecord?.project?previewExportState?.modelColorCount??0:0;
  const modelDimensionsMm=previewExportState?.project===activeRecord?.project?previewExportState?.modelDimensionsMm??null:null;
  const exportFormatAvailable = (format: ModelExportFormat): boolean => {
    if (
      !activeRecord ||
      !previewExportState ||
      previewExportState.project !== activeRecord.project ||
      previewExportState.isCompiling
    ) {
      return false;
    }
    if (format === "scad" || format === "dxf") return true;
    if(isThreeMfFormat(format)&&gradientThreeMf)return gradientThreeMf.available;
    if (format === "stl" || format === "3mf" || format === "orca3mf" || format === "orcaparts3mf")
      return Boolean(previewExportState.output);
    return OPENSCAD_EXPORT_FORMATS.some(
      (candidate) => candidate.id === format && candidate.enabled,
    );
  };

  /**
   * Why a format cannot be exported right now, or null when it can.
   * Disabled menu items show this instead of leaving the user to guess.
   */
  const exportFormatUnavailableReason = (
    format: ModelExportFormat,
  ): string | null => {
    if (historyPreviewing) {
      return "Cancel the history preview to export the current model";
    }
    if (!activeRecord || !previewExportState ||
        previewExportState.project !== activeRecord.project) {
      return "Preview is not ready yet";
    }
    if (previewExportState.isCompiling) {
      return "Updating the model — wait a moment";
    }
    if (exportFormatAvailable(format)) return null;
    if (isThreeMfFormat(format) && gradientThreeMf) {
      return "Gradient export is not ready — check the Gradient panel";
    }
    if (format === "stl" || format === "3mf" ||
        format === "orca3mf" || format === "orcaparts3mf") {
      return "No compiled model yet — wait for the preview";
    }
    return "Not available for this model";
  };

  const exportModel = async (format: ModelExportFormat, u1Nozzle?: SnapmakerU1Nozzle) => {
    if (
      !activeRecord ||
      !previewExportState ||
      !exportFormatAvailable(format)
    ) {
      return;
    }
    setExportingFormat(format);
    try {
      const filename = getSafeFilename(activeRecord.name, "model");
      if (format === "scad") {
        const entrypoint = previewExportState.project.files.find(
          (file) => file.path === previewExportState.project.entrypointPath,
        );
        if (!entrypoint) throw new Error("The OpenSCAD entrypoint is missing.");
        await downloadFile({
          content: entrypoint.content,
          filename: `${filename}.scad`,
          mimeType: "text/plain",
        });
        toast({title:"SCAD exported",description:`${filename}.scad is in your downloads folder. Re-open it here any time to keep editing.`});
      } else if (format === "dxf") {
        const dxf = await previewExportState.exportDxf();
        await downloadFile({
          content: dxf,
          filename: `${filename}.dxf`,
          mimeType: "application/dxf",
        });
        toast({title:"DXF exported",description:`Saved as ${filename}.dxf in your downloads folder.`});
      } else {
        const metadata = OPENSCAD_EXPORT_FORMATS.find(
          (candidate) => candidate.id === format && candidate.enabled,
        );
        if (!metadata) throw new Error(`Unsupported export format: ${format}`);
        if(u1Nozzle&&gradientThreeMf&&!matchesU1GradientProfile(u1Nozzle,gradientThreeMf))throw Error("Match the gradient nozzle and line width to the U1 profile, or use .3MF.");
        const baseExport = await previewExportState.exportFormat(format);
        const exported = u1Nozzle
          ? await adaptOrca3mfToSnapmakerU1(baseExport,u1Nozzle)
          : baseExport;
        const downloadFilename = u1Nozzle ? filename + ".u1-" + u1Nozzle.replace(".","") + (format === "orcaparts3mf" ? "-parts.3mf" : "-single.3mf") : format === "orca3mf" ? `${filename}.orca.3mf` : format === "orcaparts3mf" ? `${filename}.orca-parts.3mf` : `${filename}.${format}`;
        await downloadFile({
          content: exported,
          filename: downloadFilename,
          mimeType: metadata.mimeType,
        });
        if(gradientThreeMf&&isThreeMfFormat(format)){
          toast({title:"Physical gradient 3MF exported",description:`Saved as ${downloadFilename}. The selected physical filament identities are retained. Verify material profiles and toolpaths in your slicer.`});
        }else if (format === "orcaparts3mf") {
          const outcome = getOrcaPartsExportOutcome(baseExport);
          const fallback = outcome?.mode === "color-only";
          const partial = outcome?.mode === "partial";
          const reason = outcome?.reason;
          const description = fallback
            ? reason === "single-shell"
              ? "This model is one connected shell. Exported with its original colors, without inventing separate printable parts. Cutting in Orca may remove surface painting."
              : reason === "complexity"
                ? "This model is too detailed for safe browser part detection. Exported with all colors intact; automatic splitting is not guaranteed."
                : reason === "part-count"
                  ? "Too many separate components for safe browser part detection. Exported with all colors intact; splitting may remove surface painting."
                  : "No independently closed solids were detected. Exported with all colors intact; verify geometry and filament assignments in Orca."
            : partial
              ? `${outcome.closedParts} closed parts and ${outcome.separatedOpenParts ?? 0} isolated OPEN mesh parts exported. Single-color islands keep their filament assignment, but open meshes require repair before slicing; overlapping open surfaces remain grouped.`
              : `${outcome?.closedParts ?? "Multiple"} closed solids exported as separately colored parts. Check filament slots and slicing in Orca.`;
          toast({
            title: fallback ? "Orca color 3MF fallback exported" : partial ? "Orca parts 3MF partially separated" : "Orca parts 3MF exported",
            description: `Saved as ${downloadFilename}. ${description}`,
          });
        }
        if (!gradientThreeMf&&format !== "orca3mf"&&format !== "orcaparts3mf") {
          toast({title:`${format.toUpperCase()} exported`,description:`Saved as ${downloadFilename} in your downloads folder. Open it in your slicer to prepare the print.`});
        }
        if (!gradientThreeMf&&format === "orca3mf") {
          toast({
            title: "Orca color 3MF exported",
            description: `Saved as ${downloadFilename}. The 3MF stores all model colors. Orca paint assignments are included for palettes of up to 16 colors; larger palettes retain RGB without automatic painting. Map colors to available printer slots and select actual material profiles before slicing.`,
          });
        }
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : `Could not export ${format.toUpperCase()}.`;
      toast({
        title: `${format.toUpperCase()} export failed`,
        description: message,
        variant: "destructive",
      });
    } finally {
      setExportingFormat(null);
    }
  };

  /**
   * "Order print": hand the current model to a registered print service
   * (src/config/printServices.ts). This reuses the export menu's single
   * 3MF generation — the same file, another destination. A colored model
   * goes as the Orca Color (Single Object) variant, whose filament
   * painting and project filament colors Orca-based tools understand;
   * the generic .3MF's standard color data alone renders uncolored in
   * such tools. An uncolored model keeps the generic .3MF, and an active
   * gradient sends the physical gradient archive. The service tab is opened synchronously in the
   * click so popup blockers let it through, and the handoff session starts
   * listening before the file is generated so a fast service announcement
   * is not missed. If the popup is blocked or the protocol times out, the
   * manual fallback panel offers the same file as a download instead.
   */
  const orderPrint = async (service: PrintService) => {
    if (
      !activeRecord ||
      !previewExportState ||
      orderingPrintServiceId !== null ||
      !exportFormatAvailable("3mf")
    ) {
      return;
    }
    const targetWindow = window.open(service.url, "_blank");
    const session =
      targetWindow && service.handoffMethod === "postMessage"
        ? createPrintServiceHandoffSession({ service, targetWindow })
        : null;
    setOrderingPrintServiceId(service.id);
    setPrintServiceFallback(null);
    try {
      const filename = `${getSafeFilename(activeRecord.name, "model")}.3mf`;
      const mimeType =
        OPENSCAD_EXPORT_FORMATS.find((candidate) => candidate.id === "3mf")
          ?.mimeType ?? "model/3mf";
      const blob = await previewExportState.exportFormat(
        !gradientThreeMf && modelColorCount > 0 ? "orca3mf" : "3mf",
      );
      const fallback = (reason: PrintServiceFallbackReason) =>
        setPrintServiceFallback({ service, filename, mimeType, blob, reason });

      if (!targetWindow) {
        fallback("popup-blocked");
        return;
      }
      if (!session) {
        // Link-only service: the tab is open, the file goes by upload.
        fallback("link");
        return;
      }
      const sourceUrl =
        activeRecord.origin === "built-in" &&
        activeRecord.sourceRepositoryId &&
        activeRecord.sourcePath
          ? createViewerModelLink({
              kind: "library",
              repositoryId: activeRecord.sourceRepositoryId,
              path: activeRecord.sourcePath,
            })
          : undefined;
      // A pre-sliced estimate rides along only on an exact default/
      // preset match (never for a gradient archive, whose filaments
      // are the user's own); otherwise the service slices as before.
      const printEstimate = gradientThreeMf
        ? null
        : await loadPreSlicedEstimate(activeRecord).catch(() => null);
      const result = await session.send(
        { name: filename, mimeType, data: await blob.arrayBuffer() },
        { name: activeRecord.name, sourceUrl },
        printEstimate,
      );
      if (result.status === "received") {
        toast({
          title: `Model sent to ${service.name}`,
          description:
            "The print service received the model file — continue in its tab to get a price and order.",
        });
      } else {
        fallback("timeout");
      }
    } catch (error) {
      toast({
        title: `Could not send the model to ${service.name}`,
        description:
          error instanceof Error
            ? error.message
            : "Generating the model file failed.",
        variant: "destructive",
      });
    } finally {
      session?.dispose();
      setOrderingPrintServiceId(null);
    }
  };

  const downloadPrintServiceFallback = async () => {
    if (!printServiceFallback) return;
    await downloadFile({
      content: printServiceFallback.blob,
      filename: printServiceFallback.filename,
      mimeType: printServiceFallback.mimeType,
    });
    toast({
      title: "Model file downloaded",
      description: `Upload ${printServiceFallback.filename} at ${printServiceFallback.service.name} to continue.`,
    });
  };

  const dismissPrintServiceFallback = useCallback(
    () => setPrintServiceFallback(null),
    [],
  );

  return {
    previewExportState,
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
  };
}
