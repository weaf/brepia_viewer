import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrintService } from "@/config/printServices";
import {
  createPrintServiceHandoffSession,
  type PrintServiceEventTargetLike,
  type PrintServiceMessageEventLike,
} from "./printServiceHandoff";

const service: PrintService = {
  id: "noty-print-lab",
  name: "Noty Print Lab",
  description: "Order a print.",
  url: "https://weaf.github.io/Noty-design-print-price-estimator/",
  origin: "https://weaf.github.io",
  handoffMethod: "postMessage",
};

function fakeEventTarget() {
  const listeners = new Set<
    (event: PrintServiceMessageEventLike) => void
  >();
  const target: PrintServiceEventTargetLike = {
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
  };
  return {
    target,
    emit: (event: PrintServiceMessageEventLike) => {
      for (const listener of [...listeners]) listener(event);
    },
    listenerCount: () => listeners.size,
  };
}

const file = {
  name: "Box.3mf",
  mimeType: "model/3mf",
  data: new TextEncoder().encode("3mf-bytes").buffer as ArrayBuffer,
};

describe("print service handoff protocol v1", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends the file after ready and resolves on received", async () => {
    const events = fakeEventTarget();
    const targetWindow = { postMessage: vi.fn() };
    const session = createPrintServiceHandoffSession({
      service,
      targetWindow,
      eventTarget: events.target,
    });

    // Ready arrives before send() is called (file still generating).
    events.emit({
      origin: service.origin,
      source: targetWindow,
      data: { type: "brepia:print-service-ready", version: 1 },
    });
    const sending = session.send(file, {
      name: "Box",
      sourceUrl: "https://viewer.notydesign.se/?library=x&file=box.scad",
    });
    await vi.waitFor(() => expect(targetWindow.postMessage).toHaveBeenCalledOnce());
    expect(targetWindow.postMessage).toHaveBeenCalledWith(
      {
        type: "brepia:print-service-handoff",
        version: 1,
        file,
        model: {
          name: "Box",
          sourceUrl: "https://viewer.notydesign.se/?library=x&file=box.scad",
        },
      },
      "https://weaf.github.io",
    );

    events.emit({
      origin: service.origin,
      source: targetWindow,
      data: { type: "brepia:print-service-received", version: 1 },
    });
    await expect(sending).resolves.toEqual({ status: "received" });
    session.dispose();
    expect(events.listenerCount()).toBe(0);
  });

  it("includes a pre-sliced printEstimate when one is given, omits it otherwise", async () => {
    const events = fakeEventTarget();
    const targetWindow = { postMessage: vi.fn() };
    const session = createPrintServiceHandoffSession({
      service,
      targetWindow,
      eventTarget: events.target,
    });
    events.emit({
      origin: service.origin,
      source: targetWindow,
      data: { type: "brepia:print-service-ready", version: 1 },
    });
    const printEstimate = {
      version: 1 as const,
      source: "pre-sliced" as const,
      modelId: "parametric-designs:Box/box.scad",
      parameterHash: "a".repeat(64),
      dimensionsMm: { x: 10, y: 10, z: 10 },
      printTimeSeconds: 600,
      filaments: [{ colorHex: "#FFCC05", grams: 2.5 }],
      profile: { printer: "Snapmaker U1 (0.4 nozzle)", material: "PLA" },
    };
    const sending = session.send(file, { name: "Box" }, printEstimate);
    await vi.waitFor(() => expect(targetWindow.postMessage).toHaveBeenCalledOnce());
    expect(targetWindow.postMessage).toHaveBeenCalledWith(
      {
        type: "brepia:print-service-handoff",
        version: 1,
        file,
        model: { name: "Box" },
        printEstimate,
      },
      "https://weaf.github.io",
    );
    events.emit({
      origin: service.origin,
      source: targetWindow,
      data: { type: "brepia:print-service-received", version: 1 },
    });
    await expect(sending).resolves.toEqual({ status: "received" });
    session.dispose();
  });

  it("ignores ready/received from another window, origin or version", async () => {
    vi.useFakeTimers();
    const events = fakeEventTarget();
    const targetWindow = { postMessage: vi.fn() };
    const session = createPrintServiceHandoffSession({
      service,
      targetWindow,
      eventTarget: events.target,
      readyTimeoutMs: 1_000,
    });
    const sending = session.send(file, {});
    // Wrong source, wrong origin, wrong version, junk data: all ignored.
    events.emit({
      origin: service.origin,
      source: { postMessage: vi.fn() },
      data: { type: "brepia:print-service-ready", version: 1 },
    });
    events.emit({
      origin: "https://evil.example.com",
      source: targetWindow,
      data: { type: "brepia:print-service-ready", version: 1 },
    });
    events.emit({
      origin: service.origin,
      source: targetWindow,
      data: { type: "brepia:print-service-ready", version: 2 },
    });
    events.emit({ origin: service.origin, source: targetWindow, data: "ready" });

    await vi.advanceTimersByTimeAsync(1_000);
    await expect(sending).resolves.toEqual({
      status: "timeout",
      stage: "ready",
    });
    expect(targetWindow.postMessage).not.toHaveBeenCalled();
    session.dispose();
  });

  it("times out at the received stage when the service never acknowledges", async () => {
    vi.useFakeTimers();
    const events = fakeEventTarget();
    const targetWindow = { postMessage: vi.fn() };
    const session = createPrintServiceHandoffSession({
      service,
      targetWindow,
      eventTarget: events.target,
      receivedTimeoutMs: 2_000,
    });
    events.emit({
      origin: service.origin,
      source: targetWindow,
      data: { type: "brepia:print-service-ready", version: 1 },
    });
    const sending = session.send(file, {});
    await vi.advanceTimersByTimeAsync(0);
    expect(targetWindow.postMessage).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(sending).resolves.toEqual({
      status: "timeout",
      stage: "received",
    });
    session.dispose();
  });
});
