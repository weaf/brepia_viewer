import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { VersionHistoryList } from "./VersionHistoryPanel";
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

describe("VersionHistoryList", () => {
  it("explains the empty state", () => {
    const html = renderToString(
      <VersionHistoryList
        snapshots={[]}
        currentSnapshotId={null}
        restoringId={null}
        onRestore={() => {}}
      />,
    );
    expect(html).toContain("No versions yet");
    expect(html).toContain("saved automatically");
  });

  it("marks the current version and labels restore buttons with the time", () => {
    const older = snapshot(10, "2026-01-01T10:00:00.000Z");
    const current = snapshot(20, "2026-01-02T10:00:00.000Z");
    const html = renderToString(
      <VersionHistoryList
        snapshots={[current, older]}
        currentSnapshotId={current.id}
        restoringId={null}
        onRestore={() => {}}
      />,
    );
    expect(html).toContain("Current");
    expect(html).toContain("width = 20");
    expect(html).toContain("width = 10");
    expect(html).toContain('dateTime="2026-01-01T10:00:00.000Z"');
    // The current version cannot be restored onto itself; the older can.
    expect(html).toMatch(/disabled="" aria-label="Version from [^"]* is the current version"/);
    expect(html).toContain('aria-label="Restore version from');
  });

  it("disables restore buttons while a restore is running", () => {
    const older = snapshot(10, "2026-01-01T10:00:00.000Z");
    const html = renderToString(
      <VersionHistoryList
        snapshots={[older]}
        currentSnapshotId={null}
        restoringId={older.id}
        onRestore={() => {}}
      />,
    );
    expect(html).toContain("Restoring…");
    expect(html).toContain("disabled");
  });
});
