import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalModelRecord } from "@/services/localModelLibrary";

const saveLocalModel = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/services/localModelLibrary", () => ({ saveLocalModel }));
vi.mock("@/utils/downloadUtils", () => ({ downloadFile: vi.fn() }));

import { createSavedVariantActions } from "./savedVariantActions";

function makeRecord(): LocalModelRecord {
  return {
    id: "model-1",
    name: "Box",
    origin: "built-in",
    project: {
      entrypointPath: "box.scad",
      files: [{ path: "box.scad", content: "width = 35; // [5:1:40]\ncube(width);" }],
    },
    savedVariants: {
      originalParameters: { width: "10" },
      parameterSets: { Wide: { width: "35" }, Narrow: { width: "8" } },
      activeName: "Wide",
    },
    updatedAt: "2026-12-21T00:00:00.000Z",
  } as unknown as LocalModelRecord;
}

function setup() {
  const record = makeRecord();
  const activeRecordRef = { current: record as LocalModelRecord | null };
  const setActiveRecord = vi.fn((next: LocalModelRecord | null) => {
    activeRecordRef.current = next;
  });
  const toast = vi.fn();
  const actions = createSavedVariantActions({
    activeRecord: record,
    activeRecordRef,
    saveQueueRef: { current: Promise.resolve() },
    setActiveRecord: setActiveRecord as never,
    refreshLocalModels: vi.fn(async () => undefined),
    toast,
  });
  return { record, activeRecordRef, setActiveRecord, toast, actions };
}

describe("saved variant deletion", () => {
  beforeEach(() => {
    saveLocalModel.mockClear();
    saveLocalModel.mockResolvedValue(undefined);
  });

  it("updates the list immediately and toasts with Undo, without a confirm dialog", async () => {
    const { activeRecordRef, toast, actions } = setup();
    actions.remove();
    // Synchronous: list state and toast, before the IndexedDB write settles.
    expect(activeRecordRef.current?.savedVariants?.parameterSets).toEqual({
      Narrow: { width: "8" },
    });
    expect(activeRecordRef.current?.savedVariants?.activeName).toBeNull();
    expect(toast).toHaveBeenCalledTimes(1);
    const details = toast.mock.calls[0][0];
    expect(details.title).toBe("Variant deleted");
    expect(details.description).toContain('"Wide" deleted');
    expect(details.action?.props.children).toBe("Undo");
    // No second toast after the write completes.
    await vi.waitFor(() => expect(saveLocalModel).toHaveBeenCalled());
    await Promise.resolve();
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("Undo restores the deleted variant as the active one", async () => {
    const { activeRecordRef, toast, actions } = setup();
    actions.remove();
    const undo = toast.mock.calls[0][0].action;
    undo.props.onClick();
    expect(activeRecordRef.current?.savedVariants?.parameterSets).toEqual({
      Narrow: { width: "8" },
      Wide: { width: "35" },
    });
    expect(activeRecordRef.current?.savedVariants?.activeName).toBe("Wide");
    await vi.waitFor(() =>
      expect(toast.mock.calls.at(-1)?.[0].title).toBe("Variant restored"),
    );
  });

  it("restores the previous list state when the write fails", async () => {
    saveLocalModel.mockRejectedValueOnce(new Error("disk full"));
    const { record, activeRecordRef, toast, actions } = setup();
    actions.remove();
    expect(activeRecordRef.current?.savedVariants?.parameterSets).not.toHaveProperty("Wide");
    await vi.waitFor(() =>
      expect(toast.mock.calls.at(-1)?.[0].variant).toBe("destructive"),
    );
    expect(activeRecordRef.current).toBe(record);
    expect(activeRecordRef.current?.savedVariants?.parameterSets).toHaveProperty("Wide");
  });
});
