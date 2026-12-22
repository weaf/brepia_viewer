import { useRef, useState } from "react";
import { Download, FileUp, Plus, RefreshCw, Save, Trash2, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { SavedVariants } from "@/lib/openScadPresets";

/** Match the familiar OpenSCAD Customizer default naming while avoiding collisions. */
function nextVariantName(existingNames: readonly string[]): string {
  let index = 1;
  while (existingNames.includes(`New set ${index}`)) index += 1;
  return `New set ${index}`;
}

// Below the desktop breakpoint every action is an icon-only 44px touch
// target so all preset actions fit on one row; the text label returns on
// desktop. The aria-label always names the action.
const iconActionClass = "h-11 w-11 shrink-0 px-0 lg:w-auto lg:px-4";
const iconLabelClass = "hidden lg:inline";
const iconClass = "h-4 w-4 lg:mr-1.5";

export function SavedVariantsPanel({
  saved,
  onCreate,
  onApply,
  onUpdate,
  onRename,
  onDelete,
  onReset,
  onImport,
  onExport,
}: {
  saved?: SavedVariants;
  onCreate: (name: string) => void;
  onApply: (name: string) => void;
  onUpdate: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  onReset: () => void;
  onImport: (file: File) => void;
  onExport: () => void;
}) {
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const names = Object.keys(saved?.parameterSets ?? {});
  const selected = saved?.activeName ?? "";
  const autoName = nextVariantName(names);
  const submit = () => {
    if (renaming && !name.trim()) return;
    if (renaming) onRename(name.trim());
    else onCreate(name.trim() || autoName);
    setName("");
    setRenaming(false);
  };

  return (
    <section id="saved-variants-panel" data-testid="saved-variants-panel" aria-label="Saved variants" className="border-b border-adam-neutral-700 p-3 sm:p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold text-adam-text-primary">Saved variants</h2>
        <span className="text-[11px] text-adam-neutral-400">{names.length} presets</span>
      </div>
      <p className="mt-1 hidden text-xs text-adam-neutral-400 lg:block">
        Save parameter combinations for this model. Import and export standard OpenSCAD Customizer JSON.
      </p>
      <div className="mt-3 flex items-center gap-2">
        <select
          aria-label="Choose saved variant"
          value={selected}
          onChange={(event) => {
            if (event.target.value) onApply(event.target.value);
          }}
          className="h-11 w-full min-w-0 flex-1 rounded-md border border-adam-neutral-600 bg-adam-neutral-900 px-3 text-sm text-adam-text-primary"
        >
          <option value="">Current / unsaved parameters</option>
          {names.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <Button
          type="button"
          variant="outline"
          className={iconActionClass}
          onClick={onReset}
          aria-label="Restore original parameters"
          title="Restore the original model parameters"
        >
          <RefreshCw className={iconClass} aria-hidden="true" />
          <span className={iconLabelClass}>Original</span>
        </Button>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Input
          aria-label={renaming ? "New variant name" : "Name for new variant"}
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") submit(); }}
          placeholder={renaming ? "Rename selected variant" : `Name (optional: ${autoName})`}
          className="h-11 w-full min-w-0 flex-1"
        />
        {renaming && (
          <Button
            type="button"
            variant="ghost"
            className={iconActionClass}
            aria-label="Cancel rename"
            title="Cancel rename"
            onClick={() => {
              setRenaming(false);
              setName("");
            }}
          >
            <X className={iconClass} aria-hidden="true" />
            <span className={iconLabelClass}>Cancel</span>
          </Button>
        )}
      </div>
      {!renaming && (
        <p className="mt-1 hidden text-xs text-adam-neutral-400 lg:block">
          Leave the name empty to save as {autoName}. Existing variants are kept.
        </p>
      )}
      <div
        data-testid="saved-variants-actions"
        className="mt-2 flex flex-nowrap items-center gap-2 lg:flex-wrap"
      >
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          aria-label="OpenSCAD preset JSON file"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) onImport(file);
          }}
        />
        <Button
          type="button"
          variant="outline"
          className={iconActionClass}
          disabled={!selected}
          onClick={onUpdate}
          aria-label="Update selected variant"
          title={selected ? "Update selected variant with the current parameters" : "Choose a saved variant first"}
        >
          <Save className={iconClass} aria-hidden="true" />
          <span className={iconLabelClass}>Update</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          className={iconActionClass}
          disabled={!selected}
          aria-label="Rename selected variant"
          title={selected ? "Rename selected variant" : "Choose a saved variant first"}
          onClick={() => {
            setName(selected);
            setRenaming(true);
          }}
        >
          <Pencil className={iconClass} aria-hidden="true" />
          <span className={iconLabelClass}>Rename</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          className={iconActionClass}
          disabled={!selected}
          onClick={onDelete}
          aria-label="Delete selected variant"
          title={selected ? "Delete selected variant (can be undone from the toast)" : "Choose a saved variant first"}
        >
          <Trash2 className={iconClass} aria-hidden="true" />
          <span className={iconLabelClass}>Delete</span>
        </Button>
        <Button
          type="button"
          className={iconActionClass}
          disabled={renaming && !name.trim()}
          onClick={submit}
          aria-label={renaming ? "Save variant name" : "Save new variant"}
          title={renaming ? "Save variant name" : "Save new variant"}
        >
          <Plus className={iconClass} aria-hidden="true" />
          <span className={iconLabelClass}>{renaming ? "Save name" : "Save new variant"}</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          className={iconActionClass}
          onClick={() => fileRef.current?.click()}
          aria-label="Import preset JSON"
          title="Import OpenSCAD Customizer JSON"
        >
          <FileUp className={iconClass} aria-hidden="true" />
          <span className={iconLabelClass}>Import JSON</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          className={iconActionClass}
          disabled={names.length === 0}
          onClick={onExport}
          aria-label="Export preset JSON"
          title={names.length === 0 ? "Save or import a variant before exporting" : "Export OpenSCAD Customizer JSON"}
        >
          <Download className={iconClass} aria-hidden="true" />
          <span className={iconLabelClass}>Export JSON</span>
        </Button>
      </div>
    </section>
  );
}
