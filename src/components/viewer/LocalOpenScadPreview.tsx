import { createPortal } from "react-dom";
import { ActivityIndicator } from "@/components/brand";
import { GradientPanel } from "@/components/viewer/GradientPanel";
import { isThreeMfFormat, type GradientThreeMfExport } from "@/lib/gradient/gradientDownload";
import { ThreeScene } from "@/components/viewer/ThreeScene";
import { SourceMovePanel, type SelectedSourceMove } from "@/components/viewer/SourceMovePanel";
import { describeOpenScadFailure } from "@/lib/openScadFeedback";
import { PreviewDiagnostics } from "@/components/viewer/PreviewDiagnostics";
import { OpenScadConsolePanel } from "@/components/viewer/OpenScadConsolePanel";
import { PrintReadinessPanel } from "@/components/viewer/PrintReadinessPanel";
import { assessPrintReadiness, type PrintReadiness } from "@/lib/printReadiness";
import { useOpenSCAD } from "@/hooks/useOpenSCAD";
import { OPENSCAD_DEFAULT_OUTPUT_LIMIT_MIB, type OpenScadOutputLimitMiB } from "@/lib/openScadLimits";
import { useIsMobile } from "@/hooks/useIsMobile";
import { usePersistedOpen } from "@/hooks/usePersistedOpen";
import {
  getOpenScadEntrypoint,
  replaceOpenScadProjectFileContent,
  type OpenScadProject,
} from "@shared/openScadProject";
import type { DxfExporter } from "@/utils/downloadUtils";
import { createDXFProjectionCode } from "@/utils/dxfUtils";
import { type EnabledOpenScadExportFormat } from "@/lib/openScadExportFormats";
import { AlertTriangle, RefreshCw, Expand, Shrink, X } from "lucide-react";
import {
  loadNoDragHandlesNoticeDismissed,
  saveNoDragHandlesNoticeDismissed,
} from "@/lib/experimentalMode";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BufferGeometry, Group } from "three";
import { parseColoredOff } from "@/utils/offParser";
import { inspectParsedColoredOff, type OffColorInspection } from "@/utils/offColorInspector";
import { extractFeatureEdgeTopology, type FeatureEdge } from "@/lib/featureEdgeTopology";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { buildGeometryFromPreparedStl, type PreparedStlGeometry, type StlWorkerTimings } from "@/utils/preparedStlGeometry";
import type { PreparedOffMesh } from "@/utils/preparedOffMesh";
import type { PreparedOffPartsResult } from "@/utils/preparedOffParts";
import { exportColoredOffAsOrcaThreeMf, exportColoredOffAsStandardThreeMf } from "@/utils/orcaThreeMfExport";
import { exportColoredOffAsOrcaPartsThreeMf } from "@/utils/orcaSplitSafeThreeMf";
import type { DimensionHandle } from "@/lib/directManipulation";
import type { Parameter } from "@shared/types";
import {
  buildColoredGroupFromOff,
  buildColoredGroupFromPreparedOff,
  disposeColoredGroup,
} from "@/utils/coloredOffMesh";

export type LocalOpenScadPreviewExportState = {
  project: OpenScadProject;
  output?: Blob;
  isCompiling: boolean;
  exportDxf: DxfExporter;
  exportFormat: (format: EnabledOpenScadExportFormat) => Promise<Blob>;
  gradientThreeMf: {available:boolean;nozzle:number;lineWidth:number}|null;
  /** Explicit model colors in the compiled preview (0 = uncolored/unknown). */
  modelColorCount?: number;
};

export function LocalOpenScadPreview({
  project,
  assets,
  onExportStateChange,
  constrained = false,
  experimentalEnabled = false,
  experimentalFastPreview = false,
  outputLimitMiB = OPENSCAD_DEFAULT_OUTPUT_LIMIT_MIB,
  gradientEnabled = false,
  gradientActive = false,
  gradientControlsHost,
  infoControlsHost,
  onInfoWarningCountChange,
  modelId,
  sourceMoveEnabled = false,
  onApplySourceMove,
  fitKey,
  directManipulationEnabled = false,
  dimensionHandles = [],
  onDimensionCommit,
}: {
  project: OpenScadProject;
  assets: Record<string, Blob>;
  onExportStateChange?: (state: LocalOpenScadPreviewExportState) => void;
  constrained?: boolean;
  experimentalEnabled?: boolean;
  experimentalFastPreview?: boolean;
  outputLimitMiB?: OpenScadOutputLimitMiB;
  gradientEnabled?: boolean;
  gradientActive?: boolean;
  modelId?: string;
  /** Changing this re-frames the camera (e.g. history preview). */
  fitKey?: string;
  gradientControlsHost?: HTMLDivElement | null;
  infoControlsHost?: HTMLDivElement | null;
  onInfoWarningCountChange?: (count: number) => void;
  sourceMoveEnabled?: boolean;
  onApplySourceMove?: (path: string, content: string) => Promise<void>;
  directManipulationEnabled?: boolean;
  dimensionHandles?: DimensionHandle[];
  onDimensionCommit?: (parameter: Parameter, value: number) => void;
}) {
  const {
    compileProject,
    previewProjectColored,
    cancelPreview,
    isPreviewCancelled,
    previewColorFallback,
    previewCompileDurationMs,
    previewRoundTripMs,
    previewCompilePhases,
    previewConsoleLog,
    exportProject,
    writeFile,
    isCompiling,
    output,
    offOutput,
    error,
    isError,
  } = useOpenSCAD(outputLimitMiB);
  const isMobile = useIsMobile();
  const [partsOpen, setPartsOpen] = usePersistedOpen("brepia-parts-colors-open", false);
  const [viewerExpanded, setViewerExpanded] = useState(false);
  const [noHandlesNoticeDismissed, setNoHandlesNoticeDismissed] = useState(
    () => loadNoDragHandlesNoticeDismissed(modelId),
  );
  useEffect(() => {
    setNoHandlesNoticeDismissed(loadNoDragHandlesNoticeDismissed(modelId));
  }, [modelId]);
  const dismissNoHandlesNotice = useCallback(() => {
    setNoHandlesNoticeDismissed(true);
    saveNoDragHandlesNoticeDismissed(modelId);
  }, [modelId]);
  useEffect(() => {
    if (!viewerExpanded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setViewerExpanded(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [viewerExpanded]);
  const failure = isError ? describeOpenScadFailure(error) : null;
  const [geometry, setGeometry] = useState<BufferGeometry | null>(null);
  const [stlTimings, setStlTimings] = useState<{
    worker: StlWorkerTimings;
    attachMs: number;
  } | null>(null);
  const [gradientThreeMf,setGradientThreeMf]=useState<GradientThreeMfExport|null>(null);
  const activeGradientThreeMf=gradientEnabled?gradientThreeMf:null;
  const gradientThreeMfAvailable=!!activeGradientThreeMf?.available&&!isCompiling&&activeGradientThreeMf.source===offOutput&&activeGradientThreeMf.physicalStl===(output??null);
  const [gradientResult,setGradientResult] = useState<{source:Blob|undefined;group:Group|null}|null>(null);
  const setGradientGroup=useCallback((group:Group|null)=>setGradientResult({source:offOutput,group}),[offOutput]);
  // Never attach a previous model's preview while new geometry is compiling.
  const gradientGroup=!isCompiling&&gradientResult?.source===offOutput?gradientResult?.group??null:null;
  const [gradientPickPoints,setGradientPickPoints] = useState<[number,number,number][]|null>(null);
  const gradientPickBounds=useRef<{lo:[number,number,number];hi:[number,number,number]}|undefined>(undefined);
  const pickGradientPoint=useCallback((p:readonly [number,number,number])=>setGradientPickPoints(old=>{
    if(!old||old.length>=2||!p.every(Number.isFinite))return old;
    const bounds=gradientPickBounds.current;
    if(bounds&&p.some((v,i)=>v<bounds.lo[i]-1e-5||v>bounds.hi[i]+1e-5))return old;
    if(old.length===1&&Math.hypot(...p.map((v,i)=>v-old[0][i]))<0.001)return old;
    return [...old,[...p] as [number,number,number]];
  }),[]);
  useEffect(()=>{setGradientPickPoints(null);},[gradientEnabled,gradientActive,offOutput]);
  useEffect(() => {
    if (!gradientActive) return;
    const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape') setGradientPickPoints(null); };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [gradientActive]);
  const [coloredGroup, setColoredGroup] = useState<Group | null>(null);
  const [partGroup, setPartGroup] = useState<Group | null>(null);
  const [partStatus, setPartStatus] = useState<PreparedOffPartsResult["status"] | null>(null);
  const [sourceMoveSelected, setSourceMoveSelected] = useState<SelectedSourceMove | null>(null);
  const reportPartMove = useCallback((next: SelectedSourceMove | null) => {
    setSourceMoveSelected(previous => previous?.partIndex === next?.partIndex &&
      previous?.offset.every((v,i) => v === next?.offset[i]) ? previous : next);
  }, []);
  const disposePreviewParts = (group: Group) => {
    const parts = group.userData.parts as Group[] | undefined;
    if (parts) parts.forEach(part => disposeColoredGroup(part));
    else disposeColoredGroup(group);
  };
  const mountedPartsRef = useRef<Group | null>(null);
  const [featureEdges, setFeatureEdges] = useState<FeatureEdge[]>([]);
  const [offInspection, setOffInspection] = useState<OffColorInspection | null>(null);
  const [printReadiness, setPrintReadiness] = useState<PrintReadiness | null>(null);
  const [meshTimings, setMeshTimings] = useState<{
    workerTotalMs: number;
    workerBuffersMs: number;
    uiAttachMs: number;
  } | null>(null);
  const mountedGroupRef = useRef<Group | null>(null);
  const mountedGeometryRef = useRef<BufferGeometry | null>(null);
  const previousFastPreviewRef = useRef(false);
  const previousOutputLimitRef = useRef(outputLimitMiB);

  useEffect(() => {
    let cancelled = false;
    // Only the explicitly selected Experimental fast mode may interrupt an
    // in-flight compile. Normal previews keep their existing request lifecycle.
    // When turning fast mode off, cancel its last compile before restoring
    // the standard full STL+OFF output.
    if (experimentalFastPreview || previousFastPreviewRef.current || previousOutputLimitRef.current !== outputLimitMiB) {
      cancelPreview();
    }
    previousFastPreviewRef.current = experimentalFastPreview;
    previousOutputLimitRef.current = outputLimitMiB;

    const renderLatestProject = async () => {
      try {
        for (const asset of project.assets ?? []) {
          const blob = assets[asset.path];
          if (!blob)
            throw new Error(`Missing local model asset: ${asset.path}`);
          if (cancelled) return;
          await writeFile(asset.path, blob);
        }
        if (!cancelled) {
          await compileProject(project, {
            includeColorData: experimentalFastPreview ? false : undefined,
          });
        }
      } catch (cause) {
        if (!cancelled) {
          console.error("[Gallery preview] Could not compile OpenSCAD project:", cause);
        }
      }
    };

    // Merge rapid parameter commits before they reach the expensive WASM
    // worker. An outdated active fast preview is terminated above rather than
    // occupying the queue for each intermediate slider value.
    const timer = experimentalFastPreview
      ? globalThis.setTimeout(() => { void renderLatestProject(); }, 160)
      : null;
    if (timer === null) void renderLatestProject();
    return () => {
      cancelled = true;
      if (timer !== null) globalThis.clearTimeout(timer);
    };
  }, [assets, cancelPreview, compileProject, experimentalFastPreview, outputLimitMiB, project, writeFile]);

  useEffect(() => {
    setStlTimings(null);
    if (!(output instanceof Blob)) {
      // Keep the last successful preview on screen when a recompile fails
      // or times out; the error banner explains it and export stays
      // unavailable because output itself is undefined. Switching models
      // remounts this component, so nothing stale crosses models.
      return;
    }
    let cancelled = false;
    let stlWorker: Worker | null = null;

    const showGeometry = (next: BufferGeometry) => {
      if (cancelled) {
        next.dispose();
        return;
      }
      mountedGeometryRef.current?.dispose();
      mountedGeometryRef.current = next;
      setGeometry(next);
    };
    const parseOnMainThread = (buffer: ArrayBuffer) => {
      if (cancelled) return;
      try {
        const next = new STLLoader().parse(buffer);
        next.center();
        next.computeVertexNormals();
        showGeometry(next);
      } catch (cause) {
        console.error("[Gallery preview] Could not parse OpenSCAD output:", cause);
      }
    };
    const recoverWithMainThread = (cause: unknown) => {
      if (cancelled) return;
      console.warn("[Gallery preview] Experimental STL worker unavailable; falling back:", cause);
      // The original Blob was not transferred and remains available for
      // recovery and all unchanged STL/SCAD/3MF export paths.
      void output.arrayBuffer().then(parseOnMainThread).catch((error: unknown) => {
        if (!cancelled) console.error("[Gallery preview] STL fallback failed:", error);
      });
    };

    void output.arrayBuffer().then((buffer) => {
      if (cancelled) return;
      if (!experimentalEnabled || typeof Worker === "undefined") {
        parseOnMainThread(buffer);
        return;
      }
      try {
        const worker = new Worker(
          new URL("../../worker/stlGeometryWorker.ts", import.meta.url),
          { type: "module" },
        );
        stlWorker = worker;
        let settled = false;
        worker.onmessage = (event: MessageEvent<{
          ok: boolean;
          prepared?: PreparedStlGeometry;
          timings?: StlWorkerTimings;
          error?: string;
        }>) => {
          if (cancelled || settled) return;
          settled = true;
          worker.terminate();
          stlWorker = null;
          const result = event.data;
          if (!result.ok || !result.prepared || !result.timings) {
            recoverWithMainThread(new Error(result.error ?? "STL worker returned invalid data"));
            return;
          }
          try {
            const start = performance.now();
            const next = buildGeometryFromPreparedStl(result.prepared);
            const attachMs = performance.now() - start;
            showGeometry(next);
            if (!cancelled) setStlTimings({ worker: result.timings, attachMs });
          } catch (cause) {
            recoverWithMainThread(cause);
          }
        };
        worker.onerror = (event) => {
          if (cancelled || settled) return;
          settled = true;
          event.preventDefault();
          worker.terminate();
          stlWorker = null;
          recoverWithMainThread(new Error(event.message || "STL worker crashed"));
        };
        worker.onmessageerror = () => {
          if (cancelled || settled) return;
          settled = true;
          worker.terminate();
          stlWorker = null;
          recoverWithMainThread(new Error("STL worker returned unreadable geometry"));
        };
        worker.postMessage({ buffer }, [buffer]);
      } catch (cause) {
        recoverWithMainThread(cause);
      }
    }).catch((cause: unknown) => {
      if (!cancelled) console.error("[Gallery preview] Could not read OpenSCAD STL output:", cause);
    });
    return () => {
      cancelled = true;
      stlWorker?.terminate();
    };
  }, [output, experimentalEnabled]);

  useEffect(() => {
    setMeshTimings(null);
    if (!(offOutput instanceof Blob)) {
      // Same keep-last-preview policy as the STL path above: a failed
      // recompile must not blank the viewer.
      return;
    }
    let cancelled = false;
    let analysisWorker: Worker | null = null;
    const applyGroup = (
      group: Group | null,
      inspection: OffColorInspection,
      snapEdges: FeatureEdge[],
      parts: PreparedOffPartsResult | null = null,
      readiness: PrintReadiness | null = null,
    ) => {
      if (cancelled) {
        if (group) disposeColoredGroup(group);
        return;
      }
      if (mountedGroupRef.current) disposeColoredGroup(mountedGroupRef.current);
      mountedGroupRef.current = group;
      setColoredGroup(group);
      if (mountedPartsRef.current) disposePreviewParts(mountedPartsRef.current);
      const nextParts = new Group();
      for (const part of parts?.parts ?? []) {
        const object = buildColoredGroupFromPreparedOff(part.mesh, 0x00a6ff);
        if (!object) continue;
        object.userData = { index: part.index, center: part.center, triangleCount: part.triangleCount, closed: part.closed };
        nextParts.add(object);
      }
      nextParts.userData.parts = [...nextParts.children];
      mountedPartsRef.current = nextParts;
      setPartGroup(nextParts.userData.parts.length > 1 ? nextParts : null);
      setPartStatus(parts?.status ?? null);
      setOffInspection(inspection);
      setPrintReadiness(readiness);
      setFeatureEdges(snapEdges.length <= 15_000 ? snapEdges : []);
    };
    const applyAnalysis = (
      text: string,
      parsed: ReturnType<typeof parseColoredOff>,
      inspection: OffColorInspection,
      snapEdges: FeatureEdge[],
    ) => {
      if (cancelled) return;
      applyGroup(buildColoredGroupFromOff(text, 0x00a6ff, parsed), inspection, snapEdges, null, assessPrintReadiness(parsed));
    };
    const applyPreparedAnalysis = (
      prepared: PreparedOffMesh,
      inspection: OffColorInspection,
      snapEdges: FeatureEdge[],
      timings?: { totalMs: number; bufferMs: number },
      parts: PreparedOffPartsResult | null = null,
      readiness: PrintReadiness | null = null,
    ) => {
      if (cancelled) return;
      const started = performance.now();
      const group = buildColoredGroupFromPreparedOff(prepared, 0x00a6ff);
      const uiAttachMs = performance.now() - started;
      applyGroup(group, inspection, snapEdges, parts, readiness);
      if (!cancelled && timings) {
        setMeshTimings({
          workerTotalMs: timings.totalMs,
          workerBuffersMs: timings.bufferMs,
          uiAttachMs,
        });
      }
    };
    const analyzeOnMainThread = (text: string) => {
      if (cancelled) return;
      const parsed = parseColoredOff(text);
      const inspection = inspectParsedColoredOff(parsed);
      const snapEdges = parsed.faces.length <= 40_000
        ? extractFeatureEdgeTopology(parsed).edges
        : [];
      applyAnalysis(text, parsed, inspection, snapEdges);
    };
    void offOutput
      .text()
      .then((text) => {
        if (cancelled) return;
        if (!experimentalEnabled || typeof Worker === "undefined") {
          analyzeOnMainThread(text);
          return;
        }
        // Separate worker per OFF result: terminating it on cleanup cancels
        // expensive superseded analysis, not just its eventual UI update.
        try {
          const worker = new Worker(
            new URL("../../worker/offAnalysisWorker.ts", import.meta.url),
            { type: "module" },
          );
          analysisWorker = worker;
          let settled = false;
          worker.onmessage = (event: MessageEvent<{
            ok: boolean;
            prepared?: PreparedOffMesh;
            partAnalysis?: PreparedOffPartsResult;
            inspection?: OffColorInspection;
            readiness?: PrintReadiness;
            edges?: FeatureEdge[];
            timings?: { totalMs: number; bufferMs: number };
            error?: string;
          }>) => {
            if (cancelled || settled) return;
            settled = true;
            worker.terminate();
            analysisWorker = null;
            const data = event.data;
            if (!data.ok || !data.prepared || !data.inspection || !data.edges) {
              reportAnalysisError(new Error(data.error ?? "OFF worker buffer analysis failed."));
              return;
            }
            try {
              applyPreparedAnalysis(data.prepared, data.inspection, data.edges, data.timings, data.partAnalysis, data.readiness ?? null);
            } catch (cause) {
              reportAnalysisError(cause);
            }
          };
          worker.onerror = (event) => {
            if (cancelled || settled) return;
            settled = true;
            event.preventDefault();
            worker.terminate();
            analysisWorker = null;
            // The independent STL preview stays usable if experimental color
            // analysis crashes. Never synchronously repeat heavy work on UI.
            reportAnalysisError(new Error(event.message || "OFF analysis worker failed."));
          };
          worker.onmessageerror = () => {
            if (cancelled || settled) return;
            settled = true;
            worker.terminate();
            analysisWorker = null;
            reportAnalysisError(new Error("OFF worker returned unreadable geometry data."));
          };
          worker.postMessage({ text, prepareBuffers: true, prepareParts: true });
        } catch {
          analyzeOnMainThread(text);
        }
      })
      .catch(reportAnalysisError);
    function reportAnalysisError(cause: unknown) {
      if (cancelled) return;
      if (mountedGroupRef.current) disposeColoredGroup(mountedGroupRef.current);
      mountedGroupRef.current = null;
      // Leave the already compiled STL visible instead of showing stale colors.
      setColoredGroup(null);
      if (mountedPartsRef.current) disposePreviewParts(mountedPartsRef.current);
      mountedPartsRef.current = null;
      setPartGroup(null);
      setPartStatus(null);
      setFeatureEdges([]);
      setOffInspection(null);
      setPrintReadiness(null);
      setMeshTimings(null);
      console.error("[Gallery preview] Could not parse color data:", cause);
    }
    return () => {
      cancelled = true;
      analysisWorker?.terminate();
    };
  }, [offOutput, experimentalEnabled]);

  useEffect(
    () => () => {
      if (mountedGroupRef.current) disposeColoredGroup(mountedGroupRef.current);
      if (mountedPartsRef.current) disposePreviewParts(mountedPartsRef.current);
      mountedGeometryRef.current?.dispose();
    },
    [],
  );

  const exportDxf = useCallback(async () => {
    const entrypoint = getOpenScadEntrypoint(project);
    const projectionProject = replaceOpenScadProjectFileContent(
      project,
      project.entrypointPath,
      createDXFProjectionCode(entrypoint.content),
    );
    return exportProject(projectionProject, "dxf");
  }, [exportProject, project]);

  const exportFormat = useCallback(
    async (format: EnabledOpenScadExportFormat) => {
      if(isThreeMfFormat(format)&&activeGradientThreeMf){
        if(!gradientThreeMfAvailable)throw Error("The current physical gradient is not ready to export.");
        return activeGradientThreeMf.getArchive();
      }
      if (format === "3mf") {
        if (!output) throw new Error("Compile the model before exporting 3MF.");
        const modelName = getOpenScadEntrypoint(project).path.replace(/\.scad$/i, "") || "model";
        // Generic 3MF from the same colored geometry as the preview, with
        // standard 3MF color data — not from the colorless STL mesh.
        const colors = offOutput ?? await exportProject(project, "off");
        return exportColoredOffAsStandardThreeMf(await colors.text(), modelName);
      }
      if (format === "orca3mf") {
        if (!output) throw new Error("Compile the model before exporting Orca color 3MF.");
        const modelName = getOpenScadEntrypoint(project).path.replace(/\.scad$/i, "") || "model";
        // Reuse the exact per-face color output used in the live preview.
        const colors = offOutput ?? await exportProject(project, "off");
        return exportColoredOffAsOrcaThreeMf(await colors.text(), modelName);
      }
      if (format === "orcaparts3mf") {
        if (!output) throw new Error("Compile the model before exporting Orca parts 3MF.");
        const modelName = getOpenScadEntrypoint(project).path.replace(/\.scad$/i, "") || "model";
        const colors = offOutput ?? await exportProject(project, "off");
        return exportColoredOffAsOrcaPartsThreeMf(await colors.text(), modelName);
      }
      if (format === "dxf") return exportDxf();
      if (format === "svg") {
        const entrypoint = getOpenScadEntrypoint(project);
        const projectionProject = replaceOpenScadProjectFileContent(
          project,
          project.entrypointPath,
          createDXFProjectionCode(entrypoint.content),
        );
        return exportProject(projectionProject, "svg");
      }
      return exportProject(project, format);
    },
    [exportDxf, exportProject, offOutput, output, project,activeGradientThreeMf,gradientThreeMfAvailable],
  );

  useLayoutEffect(() => {
    onExportStateChange?.({project,output,isCompiling,exportDxf,exportFormat,gradientThreeMf:activeGradientThreeMf?{available:gradientThreeMfAvailable,nozzle:activeGradientThreeMf.nozzle,lineWidth:activeGradientThreeMf.lineWidth}:null,modelColorCount:(experimentalFastPreview||previewColorFallback)?0:(offInspection?.palette.length??0)});
  }, [exportDxf,exportFormat,isCompiling,onExportStateChange,output,project,activeGradientThreeMf,gradientThreeMfAvailable,experimentalFastPreview,previewColorFallback,offInspection]);

  const entrypoint = getOpenScadEntrypoint(project);
  // Visual movement is a separate opt-in from STL-only rendering.
  // Neither experiment changes the exported OpenSCAD source.
  const visualEditAllowed = experimentalEnabled;
  const fastStlOnly = experimentalFastPreview || previewColorFallback;
  const infoWarningCount =
    previewConsoleLog.entries.filter(
      (entry) => entry.level === "warning" || entry.level === "error",
    ).length +
    (printReadiness?.warnings.filter((issue) => issue.severity === "action").length ?? 0);
  useEffect(() => {
    onInfoWarningCountChange?.(infoWarningCount);
  }, [infoWarningCount, onInfoWarningCountChange]);
  const infoSections = (
    <>
      {!viewerExpanded && offInspection && !fastStlOnly && (
        <details open={partsOpen} onToggle={(e)=>setPartsOpen(e.currentTarget.open)} className="group z-10 shrink-0 border-t border-white/15 bg-adam-neutral-800 text-adam-text-primary" data-testid="off-component-inspector">
          <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs font-medium [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="shrink-0 text-adam-neutral-300 transition-transform group-open:rotate-90">▸</span>
            <span className="shrink-0">Parts & colors</span>
            <span className="break-words text-adam-neutral-300">
              {offInspection.palette.length===0
                ? "No colors set — one filament"
                : offInspection.palette.length===1
                  ? "1 color — one filament"
                  : `${offInspection.palette.length} colors to assign filaments to`}
              {offInspection.topology === "inspected" ? " · " + offInspection.components.length + (offInspection.components.length===1 ? " piece" : " pieces") : ""}
            </span>
          </summary>
          <div className="max-h-52 space-y-2 overflow-y-auto px-3 pb-3 text-xs">
            <p className="leading-snug text-adam-neutral-300">
              {offInspection.palette.length===0
                ? "The model sets no colors, so it prints with the one filament you choose in your slicer, in any export format."
                : offInspection.palette.length===1
                  ? "The model has a single color, so it prints with one filament in any export format."
                  : `These are the ${offInspection.palette.length} colors in the model. Export as Orca Color (or generic .3MF) to keep them, then assign a filament to each color in your slicer. STL export drops the colors.`}
              {offInspection.topology === "inspected" && offInspection.components.length > 1
                ? ` The model is ${offInspection.components.length} separate pieces in one file; they export together, so check in the slicer that each sits as intended.`
                : ""}
            </p>
            {offInspection.topology === "skipped-for-complexity" ? (
              <p role="status" className="text-adam-neutral-400">
                {printReadiness && printReadiness.bodyCount > 0
                  ? `The model is ${printReadiness.bodyCount} separate ${printReadiness.bodyCount === 1 ? "piece" : "pieces"}, but it has too many triangles to list each piece here. The colors below are still complete, and the pieces export together — check in the slicer that each sits as intended.`
                  : "The model has too many triangles to list its pieces here; the colors below are still complete, and the pieces export together."}
              </p>
            ) : offInspection.components.length > 1 ? (
              <ul className="grid gap-1 sm:grid-cols-2" aria-label="Model pieces">
                {offInspection.components.slice(0, 40).map((part) => (
                  <li key={part.index} className="rounded border border-white/10 p-1.5 text-adam-neutral-300">
                    <strong className="text-adam-text-primary">Piece {part.index}</strong>: {part.edgeClosed ? "closed surface" : "open surface — may need repair in the slicer"}
                    {" · "}{part.palette.length} {part.palette.length===1?"color":"colors"}
                  </li>
                ))}
                {offInspection.components.length > 40 && <li>{offInspection.components.length - 40} further pieces not shown</li>}
              </ul>
            ) : null}
            <div className="flex flex-wrap gap-1.5" aria-label="Model colors">
              {offInspection.palette.slice(0, 96).map((color, colorIndex) => (
                <span key={color.hex} className="inline-flex items-center gap-1 rounded border border-white/15 px-1.5 py-1">
                  <span className="h-3 w-3 shrink-0 rounded-sm border border-white/25" style={{ backgroundColor: color.hex }} aria-hidden="true" />
                  <span className="font-medium text-adam-text-primary">Color {colorIndex + 1}</span>
                  <span className="font-mono text-adam-neutral-400">{color.hex}</span>
                  {offInspection.triangleCount > 0 && (
                    <span className="text-adam-neutral-400">
                      ~{Math.max(1, Math.round((color.triangleCount / offInspection.triangleCount) * 100))}% of the surface
                    </span>
                  )}
                </span>
              ))}
              {offInspection.palette.length > 96 && <span>{offInspection.palette.length - 96} further colors not shown</span>}
              {offInspection.uncoloredTriangles > 0 && <span className="rounded border border-white/15 px-1.5 py-1">No color set on part of the surface — it takes the filament you assign in the slicer</span>}
            </div>
          </div>
        </details>
      )}
      {!viewerExpanded && printReadiness && !fastStlOnly && !isCompiling && (
        <PrintReadinessPanel readiness={printReadiness} defaultOpen={!isMobile} />
      )}
      {!viewerExpanded && !isCompiling && (
        <OpenScadConsolePanel log={previewConsoleLog} />
      )}
    </>
  );
  return (
    <section
      className={viewerExpanded
        ? "fixed inset-0 z-[100] flex h-[100dvh] w-screen flex-col overflow-hidden bg-adam-neutral-800"
        : `relative flex h-full flex-col overflow-hidden rounded-xl border border-adam-neutral-700 bg-adam-neutral-800 ${constrained ? "min-h-[16rem]" : "min-h-[22rem]"}`}
      aria-label="3D model preview"
    >
      <div className="absolute left-3 top-3 z-10 max-w-[calc(100%-5rem)] break-words [word-break:normal] rounded-md border border-white/10 bg-black/45 px-2.5 py-1.5 font-mono text-[10px] leading-snug text-white/75">
        {entrypoint.path}
      </div>
      <button type="button"
        className="absolute right-3 top-3 z-30 flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-black/75 text-white"
        aria-label={viewerExpanded ? "Exit expanded viewer" : "Expand 3D viewer"}
        aria-pressed={viewerExpanded}
        title={viewerExpanded ? "Restore viewer" : "Expand viewer"}
        onClick={() => setViewerExpanded(value => !value)}>
        {viewerExpanded ? <Shrink className="h-5 w-5" /> : <Expand className="h-5 w-5" />}
      </button>
      {(geometry || (!fastStlOnly && coloredGroup)) && (
        <div className="min-h-[12rem] flex-1">
          <ThreeScene
            geometry={geometry}
            coloredGroup={fastStlOnly ? null : (gradientEnabled ? gradientGroup : null) ?? coloredGroup}
            partGroup={fastStlOnly || (gradientEnabled && gradientGroup) ? null : partGroup}
            partStatus={partStatus}
            featureEdges={fastStlOnly ? [] : featureEdges}
            visualEditAllowed={visualEditAllowed}
            gradientPickPoints={gradientActive ? gradientPickPoints : null}
            onGradientCancel={()=>setGradientPickPoints(null)}
            onGradientPick={gradientActive && gradientPickPoints!==null && gradientPickPoints.length<2 ? pickGradientPoint : undefined}
            onPartMoveChange={reportPartMove}
            modelKey={modelId}
            fitKey={fitKey}
            dimensionHandles={directManipulationEnabled ? dimensionHandles : []}
            onDimensionCommit={onDimensionCommit}
            color="#00A6FF"
            isMobile={isMobile}
          />
        </div>
      )}
      {/* Overlay chip, not in-flow: taking layout height shortened the
          mobile canvas enough to push the model under the top controls.
          Pointer-events-none so it never blocks a drag. On narrow
          viewports it sits above the wrapped two-row viewer toolbar
          (bottom-2 + two 2rem rows) instead of across it. */}
      {printReadiness && !fastStlOnly && (
        <p
          data-testid="model-dimension-strip"
          className="pointer-events-none absolute bottom-[5.25rem] left-2 z-10 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md border border-white/10 bg-black/60 px-2 py-1 text-[11px] text-white/80 sm:bottom-12"
        >
          <span className="font-medium text-white">
            {printReadiness.dimensionsMm.map((value) => (value >= 100 ? value.toFixed(1) : value.toFixed(2))).join(" × ")} mm
          </span>
          <span>
            {printReadiness.bodyCount} {printReadiness.bodyCount === 1 ? "piece" : "pieces"}
            {offInspection && offInspection.palette.length > 0
              ? ` · ${offInspection.palette.length} ${offInspection.palette.length === 1 ? "color" : "colors"}`
              : " · one filament"}
          </span>
        </p>
      )}
      {/* In-flow row under the canvas, never an overlay: as a banner
          across the bottom of the 3D view it covered the dimension
          strip, the view presets and the toolbar icons on mobile.
          Dismissible, remembered per model on this device. */}
      {directManipulationEnabled &&
        dimensionHandles.length === 0 &&
        !viewerExpanded &&
        !noHandlesNoticeDismissed &&
        (geometry || coloredGroup) && (
          <div
            role="status"
            data-testid="direct-manipulation-no-handles"
            className="relative z-10 flex shrink-0 items-center gap-2 border-t border-white/10 bg-adam-neutral-800 py-0.5 pl-3 pr-1 text-[11px] leading-snug text-white/75"
          >
            <span className="min-w-0 flex-1">
              No drag handles for this model — adjust in Customize.
            </span>
            <button
              type="button"
              aria-label="Dismiss drag handles notice"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-white/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
              onClick={dismissNoHandlesNotice}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      {gradientEnabled && gradientControlsHost && createPortal(<GradientPanel key={modelId} modelId={modelId} active={gradientActive} physicalStl={output??null} source={fastStlOnly || isCompiling ? undefined : offOutput ?? undefined} title={entrypoint.path.replace(/\.scad$/i,"")} onPreview={setGradientGroup} onThreeMfExportChange={setGradientThreeMf} pickedPoints={gradientPickPoints} onStartPick={bounds=>{gradientPickBounds.current=bounds;setGradientPickPoints([]);}} onCancelPick={()=>setGradientPickPoints(null)} />, gradientControlsHost)}
      {!viewerExpanded && sourceMoveEnabled && !fastStlOnly && onApplySourceMove && (
        <SourceMovePanel
          project={project} offOutput={offOutput} selected={sourceMoveSelected}
          partCount={(partGroup?.userData.parts as Group[] | undefined)?.length ?? 0}
          isCompiling={isCompiling}
          previewProjectColored={previewProjectColored}
          onApplySourceMove={onApplySourceMove}
        />
      )}
      {isMobile ? infoControlsHost && createPortal(infoSections, infoControlsHost) : infoSections}
      {experimentalFastPreview && !isCompiling && output instanceof Blob && (
        <p
          className="z-10 shrink-0 border-t border-amber-400/25 bg-adam-neutral-800 px-3 py-2 text-xs text-amber-200"
          role="status"
          data-testid="fast-preview-color-notice"
        >
          Fast STL preview: model colors and parts inspection are hidden.
          Orca Color export builds full color data on demand.
        </p>
      )}
      {previewColorFallback && !isCompiling && output instanceof Blob && (
        <p role="status" data-testid="mesh-output-fallback-notice" className="z-10 shrink-0 border-t border-amber-400/25 bg-adam-neutral-800 px-3 py-2 text-xs text-amber-200">
          Mesh output limit ({outputLimitMiB} MiB): using binary STL preview without colors or parts inspection. Source geometry is unchanged; color export builds color data on demand and remains subject to the selected limit.
        </p>
      )}
      {!viewerExpanded && experimentalFastPreview && !isCompiling && output instanceof Blob && (
        <PreviewDiagnostics
          durationMs={previewCompileDurationMs}
          roundTripMs={previewRoundTripMs}
          compilePhases={previewCompilePhases}
          stlBytes={output.size}
          offBytes={offOutput instanceof Blob ? offOutput.size : null}
          triangleCount={fastStlOnly ? null : (offInspection?.triangleCount ?? null)}
          topology={fastStlOnly ? null : (offInspection?.topology ?? null)}
          meshTimings={meshTimings}
          stlTimings={stlTimings}
        />
      )}
      {!isCompiling && (failure || isPreviewCancelled) && (geometry || coloredGroup) && (
        <div role="alert" className="absolute inset-x-3 top-14 z-30 flex items-center gap-3 rounded-md border border-amber-400/40 bg-amber-950/90 px-3 py-2 text-xs text-amber-100">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          <p className="min-w-0 flex-1">
            <span className="font-semibold">{isPreviewCancelled ? "Preview cancelled" : failure?.title}</span>{" "}
            Showing the last successful preview. {isPreviewCancelled ? "" : failure?.message}
          </p>
          {(isPreviewCancelled || failure?.canRetry) && (
            <button
              type="button"
              className="shrink-0 rounded-md border border-amber-300/40 px-3 py-1.5 font-medium"
              onClick={() => void compileProject(project, { includeColorData: experimentalFastPreview ? false : undefined })}
            >
              Retry preview
            </button>
          )}
        </div>
      )}
      {isCompiling && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20">
          <div
            role="progressbar"
            aria-label="Compiling model"
            className="h-1 overflow-hidden bg-white/10"
          >
            <div className="h-full w-1/3 animate-[compiling-slide_1.2s_ease-in-out_infinite] bg-adam-blue" />
          </div>
          <div className="mx-3 mt-3 flex items-center gap-3 rounded-md border border-white/15 bg-black/70 px-3 py-2 text-xs text-white">
            <ActivityIndicator label="Compiling model" size="sm" />
            <p role="status" className="min-w-0 flex-1">
              <span className="font-semibold">Compiling…</span>{" "}
              {(geometry || coloredGroup)
                ? "The previous model stays visible until the new one is ready. Export waits for the new model."
                : "Building the first preview of this model."}
            </p>
            <button
              type="button"
              aria-label="Cancel preview"
              className="pointer-events-auto min-h-11 shrink-0 rounded-md border border-white/30 bg-adam-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-adam-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
              onClick={cancelPreview}
            >
              Cancel
            </button>
          </div>
          <style>{`@keyframes compiling-slide { 0% { transform: translateX(-100%);} 100% { transform: translateX(300%);} }`}</style>
        </div>
      )}
      {!isCompiling && !geometry && !coloredGroup && (
        <div className={`flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-4 text-center ${constrained ? "" : "min-h-[22rem] sm:p-8"}`}>
          {isError ? (
            <AlertTriangle className="h-7 w-7 text-amber-400" />
          ) : (
            <RefreshCw className="h-6 w-6 animate-spin text-adam-neutral-400" />
          )}
          {isPreviewCancelled ? (
            <div role="status" className="max-w-lg space-y-3 text-sm text-adam-neutral-300">
              <p className="font-semibold text-adam-text-primary">Preview cancelled</p>
              <p>The OpenSCAD worker was stopped. You can retry without reopening the model.</p>
              <button
                type="button"
                className="min-h-11 rounded-md border border-white/25 px-4 py-2 font-medium"
                onClick={() => void compileProject(project, { includeColorData: experimentalFastPreview ? false : undefined })}
              >
                Retry preview
              </button>
            </div>
          ) : failure ? (
            <div role="alert" className="max-w-lg space-y-2 text-sm text-adam-neutral-300">
              <p className="font-semibold text-adam-text-primary">{failure.title}</p>
              <p>{failure.message}</p>
              {failure.diagnostics && (
                <details className="text-left">
                  <summary className="cursor-pointer">Compiler details</summary>
                  <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words text-xs">
                    {failure.diagnostics}
                  </pre>
                </details>
              )}
              {failure.canRetry && (
                <button
                  type="button"
                  className="rounded-md border border-white/25 px-3 py-2 font-medium"
                  onClick={() => void compileProject(project, { includeColorData: experimentalFastPreview ? false : undefined })}
                >
                  Retry preview
                </button>
              )}
            </div>
          ) : (
            <p role="status" className="max-w-lg text-sm text-adam-neutral-300">
              Preparing model preview…
            </p>
          )}
        </div>
      )}
    </section>
  );
}
