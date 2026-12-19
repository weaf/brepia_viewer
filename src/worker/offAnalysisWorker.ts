import { parseColoredOff } from '../utils/offParser';
import { prepareOffParts } from '../utils/preparedOffParts';
import { inspectParsedColoredOff } from '../utils/offColorInspector';
import { extractFeatureEdgeTopology } from '../lib/featureEdgeTopology';
import { prepareColoredOffMesh, transferableOffMeshBuffers } from '../utils/preparedOffMesh';
import { assessPrintReadiness } from '../lib/printReadiness';

type WorkerScope = {
  onmessage: ((event: MessageEvent<{ text: string; prepareBuffers?: boolean; prepareParts?: boolean }>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};
const workerSelf = self as unknown as WorkerScope;
// Experimental OFF analysis stays isolated from main-thread Three.js objects.
// Old responses are still supported for worker regression tests and fallback.
workerSelf.onmessage = (event: MessageEvent<{ text: string; prepareBuffers?: boolean; prepareParts?: boolean }>) => {
  try {
    const start = performance.now();
    const parsed = parseColoredOff(event.data.text);
    const parsedAt = performance.now();
    const inspection = inspectParsedColoredOff(parsed);
    const readiness = assessPrintReadiness(parsed);
    const edges = parsed.faces.length <= 40_000
      ? extractFeatureEdgeTopology(parsed).edges
      : [];
    const inspectedAt = performance.now();

    if (event.data.prepareBuffers) {
      const prepared = prepareColoredOffMesh(parsed);
      const partAnalysis = event.data.prepareParts ? prepareOffParts(parsed) : null;
      const preparedAt = performance.now();
      workerSelf.postMessage(
        {
          ok: true,
          prepared,
          partAnalysis,
          inspection,
          readiness,
          edges,
          timings: {
            parseMs: parsedAt - start,
            inspectionMs: inspectedAt - parsedAt,
            bufferMs: preparedAt - inspectedAt,
            totalMs: preparedAt - start,
          },
        },
        [
          ...transferableOffMeshBuffers(prepared),
          ...(partAnalysis?.parts.flatMap(part => transferableOffMeshBuffers(part.mesh)) ?? []),
        ],
      );
      return;
    }

    workerSelf.postMessage({ ok: true, parsed, inspection, readiness, edges });
  } catch (error) {
    workerSelf.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
