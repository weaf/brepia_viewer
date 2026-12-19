import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import {
  createLocalProjectBackup,
  readLocalProjectBackup,
} from "@/lib/localProjectBackup";
import {
  getStorageStatus,
  requestPersistentStorage,
  type StorageStatus,
} from "@/lib/storageStatus";
import {
  clearLocalModelData,
  getAllSavedModels,
  saveLocalModelCopies,
} from "@/services/localModelLibrary";
import { downloadFile } from "@/utils/downloadUtils";

/**
 * Local project backup/restore/clear plus browser storage status.
 * Extracted from ModelGalleryView so the gallery component does not own
 * every local-data workflow.
 */
export function useLocalProjectBackup({
  onRestored,
  onCleared,
  onError,
}: {
  onRestored: () => Promise<void>;
  onCleared: () => void;
  onError: (message: string | null) => void;
}) {
  const { toast } = useToast();
  const [isBackupBusy, setIsBackupBusy] = useState(false);
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);

  const refreshStorageStatus = useCallback(async () => {
    setStorageStatus(await getStorageStatus());
  }, []);

  useEffect(() => {
    void refreshStorageStatus();
  }, [refreshStorageStatus]);

  const clearViewerData = useCallback(async () => {
    if (
      !window.confirm(
        "Clear all locally saved models, uploaded files, and changes from this browser?",
      )
    )
      return;
    try {
      await clearLocalModelData();
      onCleared();
      onError(null);
      toast({
        title: "Local data cleared",
        description:
          "Saved models, files, and changes have been removed from this browser.",
      });
      void refreshStorageStatus();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not clear local data.";
      onError(message);
      toast({
        title: "Could not clear local data",
        description: message,
        variant: "destructive",
      });
    }
  }, [onCleared, onError, refreshStorageStatus, toast]);

  const downloadProjectBackup = useCallback(async () => {
    setIsBackupBusy(true);
    try {
      const records = await getAllSavedModels();
      if (!records.length) {
        toast({
          title: "No saved projects",
          description: "Upload or save a project before creating a backup.",
        });
        return;
      }
      const zip = await createLocalProjectBackup(records);
      downloadFile({
        content: zip,
        filename: "brepia-viewer-backup-" + new Date().toISOString().slice(0, 10) + ".zip",
        mimeType: "application/zip",
      });
      toast({
        title: "Project backup downloaded",
        description: records.length + " saved project(s), including their files and assets.",
      });
    } catch (error) {
      toast({
        title: "Backup failed",
        description: error instanceof Error ? error.message : "Could not create backup ZIP.",
        variant: "destructive",
      });
    } finally {
      setIsBackupBusy(false);
    }
  }, [toast]);

  const restoreProjectBackup = useCallback(
    async (file: File) => {
      setIsBackupBusy(true);
      try {
        const copies = await readLocalProjectBackup(file);
        if (!window.confirm(
          "Restore " + copies.length + " project(s) as new local copies? Existing projects will not be overwritten.",
        )) return;
        await saveLocalModelCopies(copies);
        // Restored projects are the user's own data: ask the browser to
        // keep them instead of evicting under storage pressure.
        void requestPersistentStorage();
        await onRestored();
        toast({
          title: "Project backup restored",
          description: copies.length + " new local project(s) added. Existing models were kept.",
        });
        void refreshStorageStatus();
      } catch (error) {
        toast({
          title: "Restore failed",
          description: error instanceof Error ? error.message : "Invalid project backup ZIP.",
          variant: "destructive",
        });
      } finally {
        setIsBackupBusy(false);
      }
    },
    [onRestored, refreshStorageStatus, toast],
  );

  return {
    isBackupBusy,
    storageStatus,
    refreshStorageStatus,
    clearViewerData,
    downloadProjectBackup,
    restoreProjectBackup,
  };
}
