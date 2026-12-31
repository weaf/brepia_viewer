import { useState } from "react";
import { Code2, Folder, Link2 } from "lucide-react";
import type { BuiltInModel } from "@/services/localModelLibrary";
import { builtInModelRecordId } from "@/services/localModelLibrary";
import type { BuiltInGalleryCard } from "@/lib/builtInGalleryGroups";
import { ModelThumbnail } from "@/components/gallery/ModelThumbnail";
import { modelDisplayName, modelPurpose, modelWhatYouCanChange } from "@/lib/modelDisplay";
import { previewImageUrls } from "@/lib/builtInCatalog";
import type { ThumbnailStatus } from "@/lib/galleryThumbnail";

type FolderCard = Extract<BuiltInGalleryCard, { kind: "folder" }>;

export function BuiltInFolderCard({
  card,
  repositoryLabel,
  thumbnailUrl,
  thumbnailStale,
  thumbnailStatus,
  disabled,
  onOpen,
  onOpenChainGenerator,
  onThumbnailError,
  compact = false,
}: {
  card: FolderCard;
  repositoryLabel: string;
  thumbnailUrl?: string;
  thumbnailStale?: boolean;
  thumbnailStatus?: ThumbnailStatus;
  disabled: boolean;
  /** Denser card for the standard compact gallery grid. */
  compact?: boolean;
  onOpen: (entry: BuiltInModel) => void | Promise<void>;
  onOpenChainGenerator?: () => void;
  onThumbnailError?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <article
      data-gallery-model-id={builtInModelRecordId(card.representative.path, card.repositoryId)}
      className={`brepia-card group flex flex-col border border-adam-neutral-700 bg-adam-background-1 transition-colors hover:border-adam-neutral-500 ${compact ? "" : "min-h-64"}`}
    >
      <div className={compact ? "px-2.5 pt-2.5" : "px-4 pt-4"}>
        <ModelThumbnail
          name={card.label}
          url={thumbnailUrl}
          images={previewImageUrls(card.representative)}
          stale={thumbnailStale}
          status={thumbnailStatus}
          folder
          onError={onThumbnailError}
          className={compact ? "mb-2.5" : "mb-4"}
        />
      </div>
      <button
        type="button"
        aria-label={"Open " + card.label + " folder"}
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => !current)}
        className={`flex w-full flex-1 flex-col justify-between text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue ${compact ? "px-2.5 pb-2.5" : "px-4 pb-4"}`}
      >
        <div className="flex min-w-0 items-start gap-3">
          <Folder className="mt-0.5 h-4 w-4 shrink-0 text-adam-neutral-300" aria-hidden="true" />
          <div className="min-w-0">
            <h3 className="break-words text-sm font-medium leading-snug" title={repositoryLabel}>{card.label}</h3>
            <p className="mt-1 text-[11px] leading-snug text-adam-neutral-300">
              {modelPurpose(card.representative)}
            </p>
              <p className="mt-0.5 text-[11px] leading-snug text-adam-neutral-400">{modelWhatYouCanChange(card.representative)}</p>
            </div>
          </div>
        <div className={`${compact ? "mt-2.5" : "mt-5"} flex items-center justify-between gap-2 text-[11px] text-adam-neutral-300`}>
          <span>
            {card.entries.length === card.totalCount
              ? card.totalCount + " models"
              : card.entries.length + " of " + card.totalCount + " models"}
          </span>
          <span>{expanded ? "Hide models ↑" : "Choose model ↓"}</span>
        </div>
      </button>
      {expanded && (
        <div className="border-t border-adam-neutral-700 px-3 pb-3 pt-2" aria-label={card.label + " models"}>
          <ul className="space-y-1">
            {card.entries.map((entry) => (
              <li key={entry.repositoryId + ":" + entry.path}>
                <button
                  type="button"
                  aria-label={"Open " + modelDisplayName(entry.name)}
                  disabled={disabled}
                  onClick={() => void onOpen(entry)}
                  className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs text-adam-neutral-200 transition-colors hover:bg-adam-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue disabled:opacity-60"
                >
                  <Code2 className="h-4 w-4 shrink-0 text-adam-neutral-400" aria-hidden="true" />
                  <span className="flex-1">{modelDisplayName(entry.name)}</span>
                  <span className="shrink-0 text-adam-neutral-400">View →</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {onOpenChainGenerator && (
        <div className="border-t border-adam-neutral-700 px-3 py-3">
          <button
            type="button"
            aria-label="Open chain generator"
            onClick={onOpenChainGenerator}
            className="flex min-h-11 w-full items-center gap-3 rounded-md border border-adam-neutral-600 bg-adam-neutral-800/70 px-3 py-2 text-left text-adam-text-primary transition-colors hover:border-adam-blue hover:bg-adam-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
          >
            <Link2 className="h-5 w-5 shrink-0 text-adam-neutral-200" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">Chain generator</span>
              <span className="block text-[11px] text-adam-neutral-400">Experimental · Build a custom linked model</span>
            </span>
            <span className="shrink-0 text-xs text-adam-neutral-200">Open →</span>
          </button>
        </div>
      )}
    </article>
  );
}
