import { LayoutGrid, Rows3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  toggleGalleryDensity,
  type GalleryDensity,
} from "@/lib/galleryDensity";

/**
 * Icon in the gallery toolbar switching between the standard compact grid
 * and the previous, roomier cards. Pressed means compact is active.
 */
export function GalleryDensityToggle({
  density,
  onChange,
}: {
  density: GalleryDensity;
  onChange: (density: GalleryDensity) => void;
}) {
  const compact = density === "compact";
  const label = compact
    ? "Switch to larger gallery cards"
    : "Switch to compact gallery grid";
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label={label}
      aria-pressed={compact}
      title={label}
      onClick={() => onChange(toggleGalleryDensity(density))}
      className="h-10 w-10 shrink-0 border-adam-neutral-700"
    >
      {compact ? (
        <LayoutGrid className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Rows3 className="h-4 w-4" aria-hidden="true" />
      )}
    </Button>
  );
}
