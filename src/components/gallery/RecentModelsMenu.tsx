import { Clock3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type RecentModelMenuEntry = {
  key: string;
  name: string;
  open: () => void;
};

/**
 * Recently opened models behind one clock icon in the gallery header, next
 * to More, so the gallery starts with the models instead of a chip row.
 * Hidden entirely when there is nothing recent to open.
 */
export function RecentModelsMenu({
  entries,
  disabled = false,
}: {
  entries: readonly RecentModelMenuEntry[];
  disabled?: boolean;
}) {
  if (!entries.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-11 w-11 shrink-0 border-adam-neutral-700"
          aria-label="Recently opened models"
          title="Recently opened models"
          disabled={disabled}
        >
          <Clock3 className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-64 max-w-[calc(100vw-1rem)]"
      >
        <DropdownMenuLabel>Recently opened</DropdownMenuLabel>
        {entries.map((entry) => (
          <DropdownMenuItem
            key={entry.key}
            disabled={disabled}
            aria-label={`Open recent model ${entry.name}`}
            onSelect={entry.open}
          >
            <Clock3 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{entry.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
