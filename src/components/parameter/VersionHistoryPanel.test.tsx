import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { HistoryPreviewBanner, VersionHistoryList } from "./VersionHistoryPanel";
import { historyDiffSummary } from "@/lib/historyDiff";
import {
  createProjectSnapshot,
  type ProjectSnapshot,
} from "@/lib/projectHistory";

function snapshot(width: number, createdAt: string): ProjectSnapshot {
  return createProjectSnapshot({
    id: `snapshot-${width}`,
    modelId: "upload:test",
    createdAt,
    reason: "save",
    project: {
      schemaVersion: 1,
      entrypointPath: "model.scad",
      files: [
        {
          path: "model.scad",
          content: `width = ${width}; // [1:100]\ncube(width);\n`,
        },
      ],
    },
  });
}

const noop = () => {};

function renderList(
  overrides: Partial<Parameters<typeof VersionHistoryList>[0]> = {},
) {
  const older = snapshot(10, "2026-01-01T10:00:00.000Z");
  const current = snapshot(20, "2026-01-02T10:00:00.000Z");
  const html = renderToString(
    <VersionHistoryList
      snapshots={[current, older]}
      currentSnapshotId={current.id}
      currentParameters={{ width: "20" }}
      previewSnapshotId={null}
      restoringId={null}
      deletingId={null}
      onPreview={noop}
      onCancelPreview={noop}
      onRestore={noop}
      onDelete={noop}
      {...overrides}
    />,
  );
  return { html, older, current };
}

describe("VersionHistoryList", () => {
  it("explains the empty state", () => {
    const html = renderToString(
      <VersionHistoryList
        snapshots={[]}
        currentSnapshotId={null}
        currentParameters={{}}
        previewSnapshotId={null}
        restoringId={null}
        deletingId={null}
        onPreview={noop}
        onCancelPreview={noop}
        onRestore={noop}
        onDelete={noop}
      />,
    );
    expect(html).toContain("No versions yet");
    expect(html).toContain("saved automatically");
  });

  it("marks the current version and offers preview and delete per entry", () => {
    const { html } = renderList();
    expect(html).toContain("Current");
    expect(html).toContain("width = 20");
    expect(html).toContain("width = 10");
    expect(html).toContain('dateTime="2026-01-01T10:00:00.000Z"');
    // Every entry can be previewed (tap target + icon button) and deleted.
    expect(html.match(/aria-label="Preview version from/g)).toHaveLength(4);
    expect(html.match(/aria-label="Delete version from/g)).toHaveLength(2);
    // No restore is offered before a preview is opened.
    expect(html).not.toContain("Restore this version");
    expect(html).not.toContain('data-testid="version-history-preview"');
  });

  it("previews parameter values against the current ones before restore", () => {
    const older = snapshot(10, "2026-01-01T10:00:00.000Z");
    const { html } = renderList({ previewSnapshotId: older.id });
    expect(html).toContain('data-testid="version-history-preview"');
    expect(html).toContain("Shown in the model view");
    expect(html).toContain("current parameters are unchanged");
    // The previewed value and the current value are both visible.
    expect(html).toContain("= 10");
    expect(html).toContain("(now 20)");
    // Restore confirms from the preview; Cancel leaves without restoring.
    expect(html).toContain("Restore this version");
    expect(html).toContain('aria-label="Restore version from');
    expect(html).toContain('aria-label="Cancel preview"');
    expect(html).toContain(">Cancel</button>");
  });

  it("banner names the previewed version with Restore and Cancel", () => {
    const older = snapshot(10, "2026-01-01T10:00:00.000Z");
    const html = renderToString(
      <HistoryPreviewBanner
        snapshot={older}
        restoring={false}
        onRestore={noop}
        onCancel={noop}
      />,
    );
    expect(html).toContain('data-testid="history-preview-banner"');
    expect(html).toContain("Previewing version from");
    expect(html).toContain("current version is unchanged");
    expect(html).toContain('aria-label="Restore version from');
    expect(html).toContain('aria-label="Cancel preview"');
    // Mobile: the text takes the full row instead of a narrow column
    // beside the buttons, which share the row below it.
    expect(html).toContain("basis-full");
    expect(html).toContain("sm:basis-auto");
    expect(html).toContain("flex-1 sm:flex-none");
  });

  it("does not offer restoring the current version onto itself", () => {
    const current = snapshot(20, "2026-01-02T10:00:00.000Z");
    const { html } = renderList({ previewSnapshotId: current.id });
    expect(html).toContain("Current version");
    expect(html).toMatch(
      /disabled="" aria-label="Version from [^"]* is the current version"/,
    );
    expect(html).toContain('aria-label="Cancel preview"');
  });

  it("disables entry actions while a restore is running", () => {
    const older = snapshot(10, "2026-01-01T10:00:00.000Z");
    const { html } = renderList({
      previewSnapshotId: older.id,
      restoringId: older.id,
    });
    expect(html).toContain("Restoring…");
    expect(html).toContain("disabled");
    expect(html).toMatch(/disabled="" aria-label="Delete version from/);
  });
});

describe("historyDiffSummary", () => {
  it("summarises differences from current values in the list", () => {
    const older = snapshot(10, "2026-01-01T10:00:00.000Z");
    expect(historyDiffSummary(older, { width: "20" })).toBe(
      "1 parameter differs from now: width",
    );
    expect(historyDiffSummary(older, { width: "10" })).toBe(
      "Same parameter values as now",
    );
    const { html } = renderList();
    expect(html.replace(/<!-- -->/g, "")).toContain("differs from now: width");
    expect(html).toContain("Same parameter values as now");
  });
});
