import { formatMeshStageDuration, formatPreviewBytes, formatPreviewDuration } from "@/lib/previewDiagnostics";
import type { StlWorkerTimings } from "@/utils/preparedStlGeometry";
import type { OpenScadCompilePhases } from "@/worker/types";

type PreviewDiagnosticsProps = {
  durationMs: number | null;
  roundTripMs: number | null;
  compilePhases: OpenScadCompilePhases | null;
  stlBytes: number;
  offBytes: number | null;
  triangleCount: number | null;
  topology: "inspected" | "skipped-for-complexity" | null;
  meshTimings?: { workerTotalMs: number; workerBuffersMs: number; uiAttachMs: number } | null;
  stlTimings?: { worker: StlWorkerTimings; attachMs: number } | null;
};

/** Display-only; gated by the existing Experimental opt-in in the caller. */
export function PreviewDiagnostics({
  durationMs, roundTripMs, compilePhases, stlBytes, offBytes, triangleCount, topology, meshTimings, stlTimings,
}: PreviewDiagnosticsProps) {
  return (
    <details
      data-testid="experimental-preview-diagnostics"
      className="z-10 shrink-0 border-t border-brepia-overlay-border/15 bg-adam-neutral-800 text-adam-text-primary"
    >
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-3 py-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue">
        Preview diagnostics
        <span className="rounded border border-amber-400/40 px-1.5 py-0.5 text-[10px] font-normal text-brepia-warning-soft">
          Experimental
        </span>
      </summary>
      <div className="max-h-72 overflow-y-auto px-3 pb-3 text-xs">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2" aria-label="Preview performance statistics">
          <div>
            <dt className="text-adam-neutral-400">OpenSCAD render</dt>
            <dd className="mt-0.5 font-mono" data-testid="preview-render-duration">{formatPreviewDuration(durationMs)}</dd>
          </div>
          <div>
            <dt className="text-adam-neutral-400">STL size</dt>
            <dd className="mt-0.5 font-mono">{formatPreviewBytes(stlBytes)}</dd>
          </div>
          <div>
            <dt className="text-adam-neutral-400">OFF size</dt>
            <dd className="mt-0.5 font-mono">{formatPreviewBytes(offBytes)}</dd>
          </div>
          <div>
            <dt className="text-adam-neutral-400">Triangles</dt>
            <dd className="mt-0.5 font-mono" data-testid="preview-triangle-count">
              {triangleCount === null ? "Analyzing…" : triangleCount.toLocaleString("en-US")}
            </dd>
          </div>
          {compilePhases && (
            <>
              <div>
                <dt className="text-adam-neutral-400">Worker round-trip</dt>
                <dd className="mt-0.5 font-mono" data-testid="preview-round-trip-duration">{formatMeshStageDuration(roundTripMs)}</dd>
              </div>
              {([
                { label: "WASM initialization", value: compilePhases.wasmInitMs, test: "preview-wasm-init-duration" },
                { label: "Fonts setup", value: compilePhases.fontSetupMs, test: "preview-font-duration" },
                { label: "Cached files", value: compilePhases.cachedFilesMs, test: "preview-cached-files-duration" },
                { label: "Project files", value: compilePhases.projectMountMs, test: "preview-project-mount-duration" },
                { label: "Libraries", value: compilePhases.libraryLoadMs, test: "preview-library-duration" },
                { label: "OpenSCAD geometry", value: compilePhases.callMainMs, test: "preview-call-main-duration" },
                { label: "Read STL/OFF", value: compilePhases.outputReadMs, test: "preview-output-read-duration" },
              ] as const).map(({ label, value, test }) => (
                <div key={test}>
                  <dt className="text-adam-neutral-400">{label}</dt>
                  <dd className="mt-0.5 font-mono" data-testid={test}>{formatMeshStageDuration(value)}</dd>
                </div>
              ))}
            </>
          )}
          {stlTimings && (
            <>
              <div>
                <dt className="text-adam-neutral-400">STL worker</dt>
                <dd className="mt-0.5 font-mono" data-testid="preview-stl-worker-duration">{formatMeshStageDuration(stlTimings.worker.totalMs)}</dd>
              </div>
              <div>
                <dt className="text-adam-neutral-400">STL decode</dt>
                <dd className="mt-0.5 font-mono" data-testid="preview-stl-decode-duration">{formatMeshStageDuration(stlTimings.worker.decodeMs)}</dd>
              </div>
              <div>
                <dt className="text-adam-neutral-400">STL normals</dt>
                <dd className="mt-0.5 font-mono" data-testid="preview-stl-normals-duration">{formatMeshStageDuration(stlTimings.worker.normalsMs)}</dd>
              </div>
              <div>
                <dt className="text-adam-neutral-400">STL attach</dt>
                <dd className="mt-0.5 font-mono" data-testid="preview-stl-attach-duration">{formatMeshStageDuration(stlTimings.attachMs)}</dd>
              </div>
            </>
          )}
          {meshTimings && (
            <>
              <div>
                <dt className="text-adam-neutral-400">OFF worker</dt>
                <dd className="mt-0.5 font-mono" data-testid="preview-off-worker-duration">{formatMeshStageDuration(meshTimings.workerTotalMs)}</dd>
              </div>
              <div>
                <dt className="text-adam-neutral-400">Worker buffers</dt>
                <dd className="mt-0.5 font-mono" data-testid="preview-off-buffer-duration">{formatMeshStageDuration(meshTimings.workerBuffersMs)}</dd>
              </div>
              <div>
                <dt className="text-adam-neutral-400">Three.js attach</dt>
                <dd className="mt-0.5 font-mono" data-testid="preview-ui-mesh-duration">{formatMeshStageDuration(meshTimings.uiAttachMs)}</dd>
              </div>
            </>
          )}
        </dl>
        {topology === "skipped-for-complexity" && (
          <p role="status" className="mt-2 text-brepia-warning-soft">
            Detailed shell analysis was skipped for this larger model.
          </p>
        )}
        <p className="mt-2 leading-relaxed text-adam-neutral-400">
          All measurements describe the latest successful compile. Worker round-trip includes waiting and message transport;
          the other OpenSCAD stages are measured inside the worker. WASM initialization is repeated for each compile.
          Initial page load, asset hydration, browser paint and network download are excluded.
          STL and OFF worker timings measure mesh preparation and attachment, not OpenSCAD compilation.
          File sizes describe generated preview data, not RAM usage.
        </p>
      </div>
    </details>
  );
}
