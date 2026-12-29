import type { PrintEstimate } from "@shared/printEstimate";
import type { PrintService } from "@/config/printServices";

export type { PrintEstimate };

/**
 * Print-service handoff protocol v1 (docs/print-services.md).
 *
 * Brepia opens the service in a new tab at the user's click. The service
 * announces itself to its opener, Brepia verifies that announcement really
 * comes from the window it opened and from the service's registered origin,
 * then sends the model file to that origin only. The service acknowledges
 * receipt. If either message does not arrive in time the caller shows the
 * manual fallback (download here, upload there) — nothing is ever sent
 * without the user's click, and messages from any other window or origin
 * are ignored.
 */
export const PRINT_SERVICE_PROTOCOL_VERSION = 1;
export const PRINT_SERVICE_READY_TYPE = "brepia:print-service-ready";
export const PRINT_SERVICE_HANDOFF_TYPE = "brepia:print-service-handoff";
export const PRINT_SERVICE_RECEIVED_TYPE = "brepia:print-service-received";

export const PRINT_SERVICE_READY_TIMEOUT_MS = 20_000;
export const PRINT_SERVICE_RECEIVED_TIMEOUT_MS = 30_000;

export interface PrintServiceFile {
  name: string;
  mimeType: string;
  data: ArrayBuffer;
}

export interface PrintServiceModelMeta {
  name?: string;
  sourceUrl?: string;
}

export type PrintServiceHandoffResult =
  | { status: "received" }
  | { status: "timeout"; stage: "ready" | "received" };

/** The slice of a Window the protocol needs; injectable for tests. */
export interface PrintServiceWindowLike {
  postMessage(message: unknown, targetOrigin: string): void;
  closed?: boolean;
}

export interface PrintServiceMessageEventLike {
  origin: string;
  source: unknown;
  data: unknown;
}

/** The slice of an EventTarget the protocol needs; injectable for tests. */
export interface PrintServiceEventTargetLike {
  addEventListener(
    type: "message",
    listener: (event: PrintServiceMessageEventLike) => void,
  ): void;
  removeEventListener(
    type: "message",
    listener: (event: PrintServiceMessageEventLike) => void,
  ): void;
}

function isProtocolMessage(data: unknown, type: string): boolean {
  if (!data || typeof data !== "object") return false;
  const message = data as Record<string, unknown>;
  return (
    message.type === type &&
    message.version === PRINT_SERVICE_PROTOCOL_VERSION
  );
}

export interface PrintServiceHandoffSession {
  /**
   * Wait for the service's ready announcement (listening starts when the
   * session is created, so a fast-loading service is not missed while the
   * model file is still being generated), send the file, and wait for the
   * receipt acknowledgement.
   */
  send(
    file: PrintServiceFile,
    model: PrintServiceModelMeta,
    /**
     * Pre-sliced estimate for exactly these parameter values, when one
     * exists (shared/printEstimate.ts). Optional and backward
     * compatible: services that do not know it ignore it and slice.
     */
    printEstimate?: PrintEstimate | null,
  ): Promise<PrintServiceHandoffResult>;
  /** Stop listening. Safe to call more than once. */
  dispose(): void;
}

export function createPrintServiceHandoffSession({
  service,
  targetWindow,
  eventTarget = window as unknown as PrintServiceEventTargetLike,
  readyTimeoutMs = PRINT_SERVICE_READY_TIMEOUT_MS,
  receivedTimeoutMs = PRINT_SERVICE_RECEIVED_TIMEOUT_MS,
}: {
  service: PrintService;
  targetWindow: PrintServiceWindowLike;
  eventTarget?: PrintServiceEventTargetLike;
  readyTimeoutMs?: number;
  receivedTimeoutMs?: number;
}): PrintServiceHandoffSession {
  let readySeen = false;
  let receivedSeen = false;
  let readyWaiter: (() => void) | null = null;
  let receivedWaiter: (() => void) | null = null;
  let disposed = false;

  const onMessage = (event: PrintServiceMessageEventLike) => {
    // Only the window we opened, only the registered origin. Anything
    // else — another tab, a frame, a spoofed announcement — is ignored.
    if (event.source !== targetWindow) return;
    if (event.origin !== service.origin) return;
    if (isProtocolMessage(event.data, PRINT_SERVICE_READY_TYPE)) {
      readySeen = true;
      readyWaiter?.();
    } else if (isProtocolMessage(event.data, PRINT_SERVICE_RECEIVED_TYPE)) {
      receivedSeen = true;
      receivedWaiter?.();
    }
  };
  eventTarget.addEventListener("message", onMessage);

  const waitFor = (
    seen: () => boolean,
    register: (resolve: () => void) => void,
    timeoutMs: number,
  ): Promise<boolean> => {
    if (seen()) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(seen()), timeoutMs);
      register(() => {
        clearTimeout(timer);
        resolve(true);
      });
    });
  };

  return {
    async send(file, model, printEstimate) {
      const ready = await waitFor(
        () => readySeen,
        (resolve) => {
          readyWaiter = resolve;
        },
        readyTimeoutMs,
      );
      if (!ready) return { status: "timeout", stage: "ready" };

      targetWindow.postMessage(
        {
          type: PRINT_SERVICE_HANDOFF_TYPE,
          version: PRINT_SERVICE_PROTOCOL_VERSION,
          file: { name: file.name, mimeType: file.mimeType, data: file.data },
          model: {
            ...(model.name ? { name: model.name } : {}),
            ...(model.sourceUrl ? { sourceUrl: model.sourceUrl } : {}),
          },
          ...(printEstimate ? { printEstimate } : {}),
        },
        service.origin,
      );

      const received = await waitFor(
        () => receivedSeen,
        (resolve) => {
          receivedWaiter = resolve;
        },
        receivedTimeoutMs,
      );
      return received
        ? { status: "received" }
        : { status: "timeout", stage: "received" };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      eventTarget.removeEventListener("message", onMessage);
    },
  };
}
