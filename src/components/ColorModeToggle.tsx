import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppearance } from "@/contexts/AppearanceContext";

/**
 * Sun/moon toggle for the light/dark page mode, shown in the gallery
 * and editor headers. The icon shows the mode it switches to; the
 * label and pressed state describe the current mode.
 */
export function ColorModeToggle() {
  const { colorMode, toggleColorMode } = useAppearance();
  const isLight = colorMode === "light";
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={isLight ? "Switch to dark mode" : "Switch to light mode"}
      aria-pressed={isLight}
      title={isLight ? "Switch to dark mode" : "Switch to light mode"}
      data-testid="color-mode-toggle"
      onClick={toggleColorMode}
      className="h-11 min-h-11 w-11 min-w-11 shrink-0 gap-1.5 border-adam-neutral-700 px-0 lg:w-auto lg:px-2"
    >
      {isLight ? (
        <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
      ) : (
        <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
      )}
      <span className="hidden text-[11px] lg:inline">{isLight ? "Dark" : "Light"}</span>
    </Button>
  );
}
