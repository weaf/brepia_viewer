import {
  prepareStlGeometry,
  transferableStlGeometryBuffers,
} from '../utils/preparedStlGeometry';

type WorkerScope = {
  onmessage: ((event: MessageEvent<{ buffer: ArrayBuffer }>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};
const workerSelf = self as unknown as WorkerScope;
// Separate worker per preview; the caller terminates obsolete tasks.
// Typed array backing buffers are transferred, never cloned.
workerSelf.onmessage = (event: MessageEvent<{ buffer: ArrayBuffer }>) => {
  try {
    const { prepared, timings } = prepareStlGeometry(event.data.buffer);
    workerSelf.postMessage(
      { ok: true, prepared, timings },
      transferableStlGeometryBuffers(prepared),
    );
  } catch (error) {
    workerSelf.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
