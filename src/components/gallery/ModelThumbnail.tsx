import { useState, type CSSProperties } from "react";
import { Box, ChevronLeft, ChevronRight, Folder } from "lucide-react";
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
  images,
  stale = false,
  status,
  folder = false,
  className = "",
  onError,
}: {
  name: string;
  url?: string;
  /** Repository photos: shown as a carousel instead of a render. */
  images?: string[];
  /** Older cached image shown while the current one renders. */
  stale?: boolean;
  status?: ThumbnailStatus;
  folder?: boolean;
  className?: string;
  /** Broken image URL: parent drops it and re-renders the preview. */
  onError?: () => void;
}) {
  const [imageIndex, setImageIndex] = useState(0);
  const frame =
    "model-thumbnail-frame flex aspect-[16/9] items-center justify-center overflow-hidden border border-adam-neutral-700/70 " +
    className;
  if (images && images.length > 0) {
    const index = Math.min(imageIndex, images.length - 1);
    const step = (delta: number) =>
      setImageIndex((current) =>
        (Math.min(current, images.length - 1) + delta + images.length) %
        images.length,
      );
    return (
      <div className={frame + " relative bg-brepia-thumbnail"} data-preview-carousel>
        {/* Whole photo, never cropped: repository photos are often
            portrait or panoramic, and cover-cropping them to 16/9 hid
            most of the model. A blurred copy of the same photo fills
            the frame behind it so letterboxing does not look empty. */}
        <img
          src={images[index]}
          alt=""
          aria-hidden="true"
          loading="lazy"
          className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-md"
        />
        <img
          src={images[index]}
          alt={`Photo ${index + 1} of ${images.length} of ${name}`}
          loading="lazy"
          data-preview-photo
          className="relative h-full w-full object-contain"
        />
        {images.length > 1 && (
          <>
            <button
              type="button"
              aria-label={`Previous photo of ${name}`}
              onClick={(event) => { event.stopPropagation(); step(-1); }}
              className="absolute left-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={`Next photo of ${name}`}
              onClick={(event) => { event.stopPropagation(); step(1); }}
              className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
            <span
              aria-hidden="true"
              className="absolute bottom-1.5 left-1/2 flex -translate-x-1/2 gap-1 rounded-full bg-black/35 px-1.5 py-1"
            >
              {images.map((src, dot) => (
                <span
                  key={src}
                  className={
                    "h-1.5 w-1.5 rounded-full " +
                    (dot === index ? "bg-white" : "bg-white/45")
                  }
                />
              ))}
            </span>
            <span className="sr-only" role="status">
              Photo {index + 1} of {images.length}
            </span>
          </>
        )}
      </div>
    );
  }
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
