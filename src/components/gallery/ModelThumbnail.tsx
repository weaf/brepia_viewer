import type { CSSProperties } from "react";
import { Box, Folder } from "lucide-react";
import {
  thumbnailHue,
  thumbnailInitials,
  thumbnailStatusLabel,
  type ThumbnailStatus,
} from "@/lib/galleryThumbnail";

/**
 * One gallery card preview area. Shows the real rendered thumbnail when
 * there is one; otherwise a consistent, labelled placeholder (gradient +
 * initials + state text) so pending/failed previews never look like a
 * broken generic cube next to real previews.
 */
export function ModelThumbnail({
  name,
  url,
  stale = false,
  status,
  folder = false,
  className = "",
  onError,
}: {
  name: string;
  url?: string;
  /** Older cached image shown while the current one renders. */
  stale?: boolean;
  status?: ThumbnailStatus;
  folder?: boolean;
  className?: string;
  /** Broken image URL: parent drops it and re-renders the preview. */
  onError?: () => void;
}) {
  const frame =
    "model-thumbnail-frame flex aspect-[16/9] items-center justify-center overflow-hidden border border-adam-neutral-700/70 " +
    className;
  if (url) {
    return (
      <div className={frame + " bg-brepia-thumbnail"}>
        <img
          src={url}
          alt={`Preview of ${name}`}
          loading="lazy"
          onError={onError}
          data-thumbnail-stale={stale ? "true" : undefined}
          className="h-full w-full object-contain"
        />
      </div>
    );
  }
  const hue = thumbnailHue(name);
  const Icon = folder ? Folder : Box;
  return (
    <div
      className={frame + " model-thumbnail-placeholder"}
      role="img"
      aria-label={`${name}: ${thumbnailStatusLabel(status)}`}
      data-thumbnail-status={status ?? "pending"}
      style={{ "--thumbnail-hue": hue } as CSSProperties}
    >
      <div className="flex flex-col items-center gap-1 px-2 text-center">
        <span className="relative flex items-center justify-center">
          <Icon className="h-9 w-9 text-brepia-overlay-text/35" aria-hidden="true" />
          <span
            className="absolute text-[11px] font-bold tracking-wide text-brepia-overlay-text/85"
            aria-hidden="true"
          >
            {thumbnailInitials(name)}
          </span>
        </span>
        <span
          className={
            "text-[10px] leading-tight text-brepia-overlay-text/70" +
            (status === "loading" ? " animate-pulse" : "")
          }
        >
          {thumbnailStatusLabel(status)}
        </span>
      </div>
    </div>
  );
}
