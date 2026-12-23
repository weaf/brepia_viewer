import { FlaskConical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OPENSCAD_OUTPUT_LIMIT_CHOICES, OPENSCAD_DEFAULT_OUTPUT_LIMIT_MIB, isOpenScadOutputLimitMiB, type OpenScadOutputLimitMiB } from "@/lib/openScadLimits";
import { EXPERIMENTAL_THEMES, isExperimentalThemeId, type ExperimentalThemeId } from "@/lib/experimentalTheme";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function ExperimentalMenu({
  theme,
  onThemeChange,
  fastPreviewEnabled,
  onFastPreviewChange,
  sourceMoveEnabled,
  onSourceMoveChange,
  outputLimitMiB,
  onOutputLimitChange,
  compact = false,
}: {
  theme: ExperimentalThemeId;
  onThemeChange: (theme: ExperimentalThemeId) => void;
  fastPreviewEnabled: boolean;
  onFastPreviewChange: (enabled: boolean) => void;
  sourceMoveEnabled: boolean;
  onSourceMoveChange: (enabled: boolean) => void;
  outputLimitMiB: OpenScadOutputLimitMiB;
  onOutputLimitChange: (value: OpenScadOutputLimitMiB) => void;
  /** Icon-only trigger, used by the compact editor header. */
  compact?: boolean;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Experimental menu"
          title="Experimental features"
          className="h-11 min-h-11 min-w-10 shrink-0 gap-1 border-adam-neutral-700 px-2 sm:min-w-11 sm:gap-1.5 sm:px-2.5"
        >
          <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className={compact ? "hidden" : "text-[11px]"}>Experimental</span>
          {(theme !== "default" || fastPreviewEnabled || sourceMoveEnabled || outputLimitMiB !== OPENSCAD_DEFAULT_OUTPUT_LIMIT_MIB) && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" aria-label="An experimental tool is active" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[min(85dvh,40rem)] w-72 max-w-[calc(100vw-1rem)] overflow-y-auto p-1">
        <DropdownMenuLabel className="px-3 py-2">Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(value) => {
            if (isExperimentalThemeId(value)) onThemeChange(value);
          }}
          aria-label="Theme"
        >
          {EXPERIMENTAL_THEMES.map((option) => (
            <DropdownMenuRadioItem
              key={option.id}
              value={option.id}
              className="min-h-11"
              aria-label={`Theme: ${option.label}`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="flex shrink-0 -space-x-1" aria-hidden="true">
                  {option.swatches.map((swatch) => (
                    <span
                      key={swatch}
                      className="h-4 w-4 rounded-full border border-adam-neutral-500/60"
                      style={{ backgroundColor: swatch }}
                    />
                  ))}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-medium leading-tight">{option.label}</span>
                  <span className="text-xs leading-snug text-adam-neutral-300">{option.description}</span>
                </span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuLabel className="px-3 pb-2 pt-1 text-xs font-normal text-adam-neutral-300">
          Applies right away and is remembered on this device. Picking a theme also sets the 3D background brightness; the slider in the viewer still adjusts it.
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="px-3 py-2">Experimental features</DropdownMenuLabel>
        <DropdownMenuCheckboxItem
          checked={fastPreviewEnabled}
          onCheckedChange={(checked) => onFastPreviewChange(checked === true)}
          className="min-h-14 rounded-md border border-transparent px-2 py-2 pl-8 focus:bg-adam-neutral-800 focus:text-adam-neutral-100"
          aria-label="Enable fast STL-only preview"
        >
          <span className="flex flex-col gap-1">
            <span className="text-sm font-medium">Fast STL preview</span>
            <span className="text-xs leading-snug text-adam-neutral-300">
              Faster preview without part colors. Orca Color export remains available.
            </span>
          </span>
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={sourceMoveEnabled}
          onCheckedChange={(checked) => onSourceMoveChange(checked === true)}
          className="min-h-14 rounded-md border border-transparent px-2 py-2 pl-8 focus:bg-adam-neutral-800 focus:text-adam-neutral-100"
          aria-label="Enable source-aware Part Move"
        >
          <span className="flex flex-col gap-1">
            <span className="text-sm font-medium">Source Move</span>
            <span className="text-xs leading-snug text-adam-neutral-300">
              Find the SCAD code behind a moved part and verify before applying.
            </span>
          </span>
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="px-3 py-2">Mesh output limit</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={String(outputLimitMiB)}
          onValueChange={(value) => {
            const limit = Number(value);
            if (isOpenScadOutputLimitMiB(limit)) onOutputLimitChange(limit);
          }}
          aria-label="Mesh output limit"
        >
          {OPENSCAD_OUTPUT_LIMIT_CHOICES.map(limit => (
            <DropdownMenuRadioItem key={limit} value={String(limit)} className="min-h-10" aria-label={`Mesh output limit ${limit} MiB`}>
              {limit} MiB{limit === 128 ? " (default)" : limit === 64 ? " (low memory)" : limit === 512 ? " (experimental maximum)" : " (high capacity)"}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuLabel className="px-3 pb-2 pt-1 text-xs font-normal text-adam-neutral-300">
          Higher limits need more memory and may fail on mobile. Resets when the page reloads.
        </DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
