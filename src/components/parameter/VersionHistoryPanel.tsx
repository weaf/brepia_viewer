import { useCallback, useEffect, useRef, useState } from "react";
import { History, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import {
  MAX_PROJECT_SNAPSHOTS,
  projectSnapshotFingerprint,
  projectSnapshotReasonLabel,
  type ProjectSnapshot,
} from "@/lib/projectHistory";
import { formatStorageBytes } from "@/lib/storageStatus";
import {
  listProjectHistory,
  restoreProjectSnapshot,
  type LocalModelRecord,
} from "@/services/localModelLibrary";
import { cn } from "@/lib/utils";

function formatSnapshotTime(createdAt: string): string {
  return new Date(createdAt).toLocaleString(undefined, {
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

/** Presentational list, kept separate so it can be rendered in tests. */
export function VersionHistoryList({
  snapshots,
  currentSnapshotId,
  restoringId,
  onRestore,
}: {
  snapshots: readonly ProjectSnapshot[];
  currentSnapshotId: string | null;
  restoringId: string | null;
  onRestore: (snapshot: ProjectSnapshot) => void;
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
        const time = formatSnapshotTime(snapshot.createdAt);
        return (
          <li
            key={snapshot.id}
            className={cn(
              "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border px-3 py-2",
              isCurrent
                ? "border-adam-blue/50 bg-adam-blue/10"
                : "border-adam-neutral-700 bg-adam-neutral-900/40",
            )}
          >
            <div className="min-w-0 flex-1 basis-48">
              <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-adam-text-primary">
                <time dateTime={snapshot.createdAt}>{time}</time>
                {isCurrent && (
                  <span className="rounded-full bg-adam-blue/25 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                    Current
                  </span>
                )}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-adam-neutral-400">
                {projectSnapshotReasonLabel(snapshot.reason)} ·{" "}
                {snapshot.project.files.length}{" "}
                {snapshot.project.files.length === 1 ? "file" : "files"} ·{" "}
                {formatStorageBytes(snapshot.byteSize)}
              </p>
              <p
                className="truncate font-mono text-[11px] text-adam-neutral-400"
                title={parameterSummary(snapshot)}
              >
                {parameterSummary(snapshot)}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              className="h-11 shrink-0"
              disabled={isCurrent || restoringId !== null}
              aria-label={
                isCurrent
                  ? `Version from ${time} is the current version`
                  : `Restore version from ${time}`
              }
              onClick={() => onRestore(snapshot)}
            >
              <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {restoringId === snapshot.id ? "Restoring…" : "Restore"}
            </Button>
          </li>
        );
      })}
    </ol>
  );
}

export function VersionHistoryPanel({
  record,
  onRestored,
}: {
  record: LocalModelRecord;
  onRestored: (record: LocalModelRecord) => void;
}) {
  const { toast } = useToast();
  const [snapshots, setSnapshots] = useState<ProjectSnapshot[] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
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

  const restore = async (snapshot: ProjectSnapshot) => {
    const time = formatSnapshotTime(snapshot.createdAt);
    if (
      !window.confirm(
        `Restore the version from ${time}? ` +
          "Your current version is saved to the history first, so you can " +
          "restore it again afterwards.",
      )
    ) {
      return;
    }
    setRestoringId(snapshot.id);
    setErrorMessage(null);
    try {
      const restored = await restoreProjectSnapshot(record.id, snapshot.id);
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
        kept in this browser. Restoring a version first saves your current
        version, so nothing is lost.
      </p>
      {errorMessage && (
        <p
          role="alert"
          className="mt-3 rounded-md border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-200"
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
          restoringId={restoringId}
          onRestore={(snapshot) => void restore(snapshot)}
        />
      )}
    </section>
  );
}
