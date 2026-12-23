import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, History, RotateCcw, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import {
  MAX_PROJECT_SNAPSHOTS,
  projectSnapshotFingerprint,
  projectSnapshotReasonLabel,
  type ProjectSnapshot,
} from "@/lib/projectHistory";
import { captureCustomizerValues } from "@/lib/openScadPresets";
import { formatStorageBytes } from "@/lib/storageStatus";
import {
  deleteProjectSnapshot,
  listProjectHistory,
  restoreProjectSnapshot,
  type LocalModelRecord,
} from "@/services/localModelLibrary";
import { cn } from "@/lib/utils";
import { historyDiffSummary } from "@/lib/historyDiff";

function formatSnapshotTime(createdAt: string): string {
  return new Date(createdAt).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function parameterSummary(snapshot: ProjectSnapshot): string {
  const entries = Object.entries(snapshot.parameters);
  if (!entries.length) return "No parameters";
  const shown = entries
    .slice(0, 3)
    .map(([name, value]) => `${name} = ${value}`)
    .join(", ");
  return entries.length > 3 ? `${shown}, …` : shown;
}

/**
 * Banner shown over the workspace while a history version is previewed in
 * the model view. Previewing never changes the current model: Restore
 * applies the version, Cancel returns to the current values.
 */
export function HistoryPreviewBanner({
  snapshot,
  restoring,
  onRestore,
  onCancel,
}: {
  snapshot: ProjectSnapshot;
  restoring: boolean;
  onRestore: () => void;
  onCancel: () => void;
}) {
  const time = formatSnapshotTime(snapshot.createdAt);
  return (
    <div
      data-testid="history-preview-banner"
      role="status"
      className="mx-3 mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-adam-blue/50 bg-adam-blue/10 px-3 py-2 text-xs text-adam-text-primary lg:mx-5"
    >
      <span className="flex min-w-0 basis-full items-center gap-2 sm:basis-auto sm:flex-1">
        <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          Previewing version from {time} in the model view — your current
          version is unchanged.
        </span>
      </span>
      <Button
        type="button"
        className="h-11 flex-1 sm:flex-none"
        disabled={restoring}
        aria-label={`Restore version from ${time}`}
        onClick={onRestore}
      >
        <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden="true" />
        {restoring ? "Restoring…" : "Restore"}
      </Button>
      <Button
        type="button"
        variant="outline"
        className="h-11 flex-1 sm:flex-none"
        disabled={restoring}
        aria-label="Cancel preview"
        onClick={onCancel}
      >
        <X className="mr-1.5 h-4 w-4" aria-hidden="true" />
        Cancel
      </Button>
    </div>
  );
}

/**
 * Preview of one version's parameter values, shown before any restore.
 * The version is rendered in the model view and the parameter fields show
 * its values; previewing never changes the current model.
 */
export function VersionPreview({
  snapshot,
  currentParameters,
  isCurrent,
  restoring,
  onRestore,
  onCancel,
}: {
  snapshot: ProjectSnapshot;
  currentParameters: Record<string, string>;
  isCurrent: boolean;
  restoring: boolean;
  onRestore: (snapshot: ProjectSnapshot) => void;
  onCancel: () => void;
}) {
  const time = formatSnapshotTime(snapshot.createdAt);
  const names = [
    ...Object.keys(snapshot.parameters),
    ...Object.keys(currentParameters).filter(
      (name) => !(name in snapshot.parameters),
    ),
  ];
  return (
    <div
      data-testid="version-history-preview"
      className="mt-2 w-full rounded-md border border-adam-blue/40 bg-adam-blue/5 px-3 py-2"
    >
      <p className="text-xs font-medium text-adam-text-primary">
        Preview of the version from {time}
      </p>
      <p className="mt-0.5 text-[11px] leading-relaxed text-adam-neutral-400">
        Shown in the model view and the parameter fields — preview only,
        your current parameters are unchanged. Restoring first saves your
        current version to the history, so it can be restored again
        afterwards.
      </p>
      {names.length ? (
        <dl className="mt-2 flex flex-col gap-1">
          {names.map((name) => {
            const previewValue = snapshot.parameters[name];
            const currentValue = currentParameters[name];
            const changed = previewValue !== currentValue;
            return (
              <div
                key={name}
                className="flex flex-wrap items-baseline gap-x-2 font-mono text-[11px]"
              >
                <dt className="text-adam-neutral-300">{name}</dt>
                <dd className={changed ? "text-adam-text-primary" : "text-adam-neutral-400"}>
                  {`= ${previewValue ?? "(not set)"}`}
                </dd>
                {changed && (
                  <dd className="text-adam-neutral-500">
                    {`(now ${currentValue ?? "(not set)"})`}
                  </dd>
                )}
              </div>
            );
          })}
        </dl>
      ) : (
        <p className="mt-2 text-[11px] text-adam-neutral-400">
          No parameters in this version.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          className="h-11"
          disabled={isCurrent || restoring}
          aria-label={
            isCurrent
              ? `Version from ${time} is the current version`
              : `Restore version from ${time}`
          }
          onClick={() => onRestore(snapshot)}
        >
          <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden="true" />
          {restoring ? "Restoring…" : isCurrent ? "Current version" : "Restore this version"}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-11"
          disabled={restoring}
          aria-label="Cancel preview"
          onClick={onCancel}
        >
          <X className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** Presentational list, kept separate so it can be rendered in tests. */
export function VersionHistoryList({
  snapshots,
  currentSnapshotId,
  currentParameters,
  previewSnapshotId,
  restoringId,
  deletingId,
  onPreview,
  onCancelPreview,
  onRestore,
  onDelete,
}: {
  snapshots: readonly ProjectSnapshot[];
  currentSnapshotId: string | null;
  currentParameters: Record<string, string>;
  previewSnapshotId: string | null;
  restoringId: string | null;
  deletingId: string | null;
  onPreview: (snapshot: ProjectSnapshot) => void;
  onCancelPreview: () => void;
  onRestore: (snapshot: ProjectSnapshot) => void;
  onDelete: (snapshot: ProjectSnapshot) => void;
}) {
  if (!snapshots.length) {
    return (
      <p className="mt-3 text-xs leading-relaxed text-adam-neutral-400">
        No versions yet. A version is saved automatically whenever this
        project is saved, so check back after your next edit.
      </p>
    );
  }
  return (
    <ol className="mt-3 flex flex-col gap-2">
      {snapshots.map((snapshot) => {
        const isCurrent = snapshot.id === currentSnapshotId;
        const isPreviewing = snapshot.id === previewSnapshotId;
        const time = formatSnapshotTime(snapshot.createdAt);
        const busy = restoringId !== null || deletingId !== null;
        return (
          <li
            key={snapshot.id}
            className={cn(
              "flex flex-wrap items-center gap-x-2 gap-y-2 rounded-md border px-3 py-2",
              isCurrent
                ? "border-adam-blue/50 bg-adam-blue/10"
                : "border-adam-neutral-700 bg-adam-neutral-900/40",
            )}
          >
            <button
              type="button"
              className="min-h-11 min-w-0 flex-1 basis-48 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
              aria-expanded={isPreviewing}
              aria-label={`Preview version from ${time}`}
              title="Preview this version in the model view before restoring"
              onClick={() => (isPreviewing ? onCancelPreview() : onPreview(snapshot))}
            >
              <span className="flex flex-wrap items-center gap-2 text-xs font-medium text-adam-text-primary">
                <time dateTime={snapshot.createdAt}>{time}</time>
                {isCurrent && (
                  <span className="rounded-full bg-adam-blue/25 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                    Current
                  </span>
                )}
              </span>
              <span className="mt-0.5 block truncate text-[11px] text-adam-neutral-400">
                {projectSnapshotReasonLabel(snapshot.reason)} ·{" "}
                {snapshot.project.files.length}{" "}
                {snapshot.project.files.length === 1 ? "file" : "files"} ·{" "}
                {formatStorageBytes(snapshot.byteSize)}
              </span>
              <span
                className="block truncate text-[11px] text-adam-neutral-300"
                title={parameterSummary(snapshot)}
              >
                {historyDiffSummary(snapshot, currentParameters)}
              </span>
            </button>
            <Button
              type="button"
              variant="outline"
              className="h-11 w-11 shrink-0 px-0 lg:w-auto lg:px-4"
              disabled={busy}
              aria-expanded={isPreviewing}
              aria-label={`Preview version from ${time}`}
              title="Preview this version in the model view"
              onClick={() => (isPreviewing ? onCancelPreview() : onPreview(snapshot))}
            >
              <Eye className="h-4 w-4 lg:mr-1.5" aria-hidden="true" />
              <span className="hidden lg:inline">Preview</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-11 w-11 shrink-0 text-adam-neutral-300 hover:bg-brepia-danger/15 hover:text-brepia-danger"
              disabled={busy}
              aria-label={`Delete version from ${time}`}
              title="Delete this version from the history"
              onClick={() => onDelete(snapshot)}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
            {isPreviewing && (
              <VersionPreview
                snapshot={snapshot}
                currentParameters={currentParameters}
                isCurrent={isCurrent}
                restoring={restoringId === snapshot.id}
                onRestore={onRestore}
                onCancel={onCancelPreview}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function VersionHistoryPanel({
  record,
  previewSnapshotId,
  onPreviewChange,
  onRestored,
}: {
  record: LocalModelRecord;
  /** Controlled by the workspace, which renders the previewed version. */
  previewSnapshotId: string | null;
  onPreviewChange: (snapshot: ProjectSnapshot | null) => void;
  onRestored: (record: LocalModelRecord) => void;
}) {
  const { toast } = useToast();
  const [snapshots, setSnapshots] = useState<ProjectSnapshot[] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const loadSequenceRef = useRef(0);

  const reload = useCallback(async () => {
    const sequence = ++loadSequenceRef.current;
    try {
      const history = await listProjectHistory(record.id);
      if (loadSequenceRef.current !== sequence) return;
      setSnapshots(history);
      setErrorMessage(null);
    } catch (error) {
      if (loadSequenceRef.current !== sequence) return;
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Could not load the version history.",
      );
    }
  }, [record.id]);

  // Reload when the panel opens for a model and after each save of it, so a
  // fresh snapshot appears without reopening the panel.
  useEffect(() => {
    void reload();
  }, [reload, record.updatedAt]);

  const currentSnapshotId = (() => {
    if (!snapshots?.length) return null;
    let fingerprint: string;
    try {
      fingerprint = projectSnapshotFingerprint(
        record.project,
        record.savedVariants,
      );
    } catch {
      return null;
    }
    const match = snapshots.find((snapshot) => {
      try {
        return (
          projectSnapshotFingerprint(
            snapshot.project,
            snapshot.savedVariants,
          ) === fingerprint
        );
      } catch {
        return false;
      }
    });
    return match?.id ?? null;
  })();

  const currentParameters = (() => {
    const entrypoint = record.project.files.find(
      (file) => file.path === record.project.entrypointPath,
    );
    if (!entrypoint) return {};
    try {
      return captureCustomizerValues(entrypoint.content);
    } catch {
      return {};
    }
  })();

  const restore = async (snapshot: ProjectSnapshot) => {
    const time = formatSnapshotTime(snapshot.createdAt);
    setRestoringId(snapshot.id);
    setErrorMessage(null);
    try {
      const restored = await restoreProjectSnapshot(record.id, snapshot.id);
      onPreviewChange(null);
      onRestored(restored);
      toast({
        title: "Version restored",
        description: `${record.name} now matches the version from ${time}.`,
      });
      await reload();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not restore this version.";
      setErrorMessage(message);
      toast({
        title: "Could not restore version",
        description: message,
        variant: "destructive",
      });
    } finally {
      setRestoringId(null);
    }
  };

  const remove = async (snapshot: ProjectSnapshot) => {
    const time = formatSnapshotTime(snapshot.createdAt);
    if (
      !window.confirm(
        `Delete the version from ${time} from the history? ` +
          "The current model is not changed, but this version can no " +
          "longer be restored.",
      )
    ) {
      return;
    }
    setDeletingId(snapshot.id);
    setErrorMessage(null);
    try {
      const deleted = await deleteProjectSnapshot(record.id, snapshot.id);
      if (previewSnapshotId === snapshot.id) onPreviewChange(null);
      toast({
        title: deleted ? "Version deleted" : "Version already gone",
        description: deleted
          ? `The version from ${time} was removed from the history.`
          : `The version from ${time} is no longer in the history.`,
      });
      await reload();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Could not delete this version.";
      setErrorMessage(message);
      toast({
        title: "Could not delete version",
        description: message,
        variant: "destructive",
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section
      id="version-history-panel"
      data-testid="version-history-panel"
      aria-label="Version history"
      className="border-b border-adam-neutral-700 p-3 sm:p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-adam-text-primary">
          <History className="h-4 w-4" aria-hidden="true" />
          Version history
        </h2>
        <span className="text-[11px] text-adam-neutral-400">
          {snapshots === null
            ? "Loading…"
            : `${snapshots.length} of ${MAX_PROJECT_SNAPSHOTS} versions`}
        </span>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-adam-neutral-400">
        The latest {MAX_PROJECT_SNAPSHOTS} saved versions of this project are
        kept in this browser. Tap the eye to preview a version in the model view before
        restoring; restoring first saves your current version, so nothing is
        lost.
      </p>
      {errorMessage && (
        <p
          role="alert"
          className="mt-3 rounded-md border border-red-500/30 bg-brepia-danger/15 px-3 py-2 text-xs text-brepia-danger"
        >
          {errorMessage}
        </p>
      )}
      {snapshots === null && !errorMessage ? (
        <p role="status" className="mt-3 text-xs text-adam-neutral-400">
          Loading version history…
        </p>
      ) : (
        <VersionHistoryList
          snapshots={snapshots ?? []}
          currentSnapshotId={currentSnapshotId}
          currentParameters={currentParameters}
          previewSnapshotId={previewSnapshotId}
          restoringId={restoringId}
          deletingId={deletingId}
          onPreview={(snapshot) => onPreviewChange(snapshot)}
          onCancelPreview={() => onPreviewChange(null)}
          onRestore={(snapshot) => void restore(snapshot)}
          onDelete={(snapshot) => void remove(snapshot)}
        />
      )}
    </section>
  );
}
