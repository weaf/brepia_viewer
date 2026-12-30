import { useRef, useState } from "react";
import { Download, FileUp, Plus, RefreshCw, Save, Trash2, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { variantDisplayName, type SavedVariants } from "@/lib/openScadPresets";

/** Match the familiar OpenSCAD Customizer default naming while avoiding collisions. */
function nextVariantName(existingNames: readonly string[]): string {
  const taken = new Set(existingNames.map(variantDisplayName));
  let index = 1;
  while (taken.has(`New set ${index}`)) index += 1;
  return `New set ${index}`;
}

// Every action carries a visible text label at every width: icon-only
// buttons gave touch users no way to tell the six actions apart, and a
// disabled action's reason lived only in a hover tooltip. Below desktop
// the actions form a 3x2 grid with the label under the icon; on desktop
// they sit in one wrapping row, icon beside label. The aria-label always
// names the full action.
const iconActionClass =
  "h-12 min-w-0 flex-col gap-0.5 px-1 text-[11px] lg:h-11 lg:w-auto lg:flex-row lg:gap-0 lg:px-4 lg:text-sm";
const iconClass = "h-4 w-4 shrink-0 lg:mr-1.5";
// Buttons beside the select/input keep icon and label side by side.
const inlineActionClass = "h-11 w-auto shrink-0 px-2.5";
const inlineIconClass = "mr-1.5 h-4 w-4 shrink-0";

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
  // Why some actions are disabled, shown as text (not only a tooltip,
  // which touch users never see) and linked via aria-describedby.
  const disabledHints: string[] = [];
  if (!selected) {
    disabledHints.push("Choose a saved variant to update, rename or delete it.");
  }
  if (names.length === 0) {
    disabledHints.push("Save or import a variant before exporting.");
  }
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
          {names.map((item) => <option key={item} value={item}>{variantDisplayName(item)}</option>)}
        </select>
        <Button
          type="button"
          variant="outline"
          className={inlineActionClass}
          onClick={onReset}
          aria-label="Restore original parameters"
          title="Restore the original model parameters"
        >
          <RefreshCw className={inlineIconClass} aria-hidden="true" />
          <span>Original</span>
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
            className={inlineActionClass}
            aria-label="Cancel rename"
            title="Cancel rename"
            onClick={() => {
              setRenaming(false);
              setName("");
            }}
          >
            <X className={inlineIconClass} aria-hidden="true" />
            <span>Cancel</span>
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
        className="mt-2 grid grid-cols-3 gap-2 lg:flex lg:flex-wrap lg:items-center"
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
          aria-describedby={!selected ? "saved-variants-disabled-hint" : undefined}
          title={selected ? "Update selected variant with the current parameters" : "Choose a saved variant first"}
        >
          <Save className={iconClass} aria-hidden="true" />
          <span>Update</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          className={iconActionClass}
          disabled={!selected}
          aria-label="Rename selected variant"
          aria-describedby={!selected ? "saved-variants-disabled-hint" : undefined}
          title={selected ? "Rename selected variant" : "Choose a saved variant first"}
          onClick={() => {
            setName(variantDisplayName(selected));
            setRenaming(true);
          }}
        >
          <Pencil className={iconClass} aria-hidden="true" />
          <span>Rename</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          className={iconActionClass}
          disabled={!selected}
          onClick={onDelete}
          aria-label="Delete selected variant"
          aria-describedby={!selected ? "saved-variants-disabled-hint" : undefined}
          title={selected ? "Delete selected variant (can be undone from the toast)" : "Choose a saved variant first"}
        >
          <Trash2 className={iconClass} aria-hidden="true" />
          <span>Delete</span>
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
          <span>{renaming ? "Save name" : <>Save new<span className="hidden lg:inline"> variant</span></>}</span>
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
          <span>Import<span className="hidden lg:inline"> JSON</span></span>
        </Button>
        <Button
          type="button"
          variant="outline"
          className={iconActionClass}
          disabled={names.length === 0}
          onClick={onExport}
          aria-label="Export preset JSON"
          aria-describedby={names.length === 0 ? "saved-variants-disabled-hint" : undefined}
          title={names.length === 0 ? "Save or import a variant before exporting" : "Export OpenSCAD Customizer JSON"}
        >
          <Download className={iconClass} aria-hidden="true" />
          <span>Export<span className="hidden lg:inline"> JSON</span></span>
        </Button>
      </div>
      {disabledHints.length > 0 && (
        <p
          id="saved-variants-disabled-hint"
          data-testid="saved-variants-disabled-hint"
          className="mt-2 text-xs leading-relaxed text-adam-neutral-400"
        >
          {disabledHints.join(" ")}
        </p>
      )}
    </section>
  );
}
