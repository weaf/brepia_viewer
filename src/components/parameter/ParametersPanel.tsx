import { useMemo, useState } from "react";
import { RotateCcw, Search, X } from "lucide-react";
import type { Parameter } from "@shared/types";
import { paletteSlots, pickedColor, shownColor } from "@/lib/paletteSlots";
import { ParameterInput } from "@/components/parameter/ParameterInput";
import { Input } from "@/components/ui/input";
import {
  baselineValueFor,
  filterParameters,
  inactiveParameterReason,
  organizeParameterGroups,
  isParameterChanged,
  parameterSearchMatch,
  type ParameterBaseline,
} from "@/lib/parameterPanel";

/** Search appears once the list is long enough to need it. */
const SEARCH_THRESHOLD = 8;

/**
 * Model parameters with structure: Customizer groups from the source as
 * collapsible sections, search for long lists, a dot on parameters that
 * differ from the model's original values, per-parameter reset, and
 * reset-all. Without a baseline (original values unknown) no changed
 * marking or reset is shown rather than guessing.
 */
export function ParametersPanel({
  parameters,
  source = "",
  baseline,
  readOnly = false,
  onCommit,
  onResetParameter,
  onResetAll,
}: {
  parameters: Parameter[];
  source?: string;
  baseline?: ParameterBaseline;
  /** History preview: values are shown but cannot be edited or saved. */
  readOnly?: boolean;
  onCommit: (parameter: Parameter, value: Parameter["value"]) => void;
  onResetParameter: (parameter: Parameter, value: Parameter["value"]) => void;
  onResetAll: (changed: { parameter: Parameter; value: Parameter["value"] }[]) => void;
}) {
  const slots = useMemo(() => paletteSlots(source, parameters), [source, parameters]);
  const [query, setQuery] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);
  // Null until the user toggles a group: by default only the first
  // (essential) group is open, so a 49-parameter model does not present
  // as one expanded wall. Searching or Changed-only opens every group
  // that has matches.
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string> | null>(null);
  // Changes that were already there when the model opened (autosaved
  // earlier) get a discreet keep-or-reset choice, once.
  const [earlierChangeCount] = useState(
    () => parameters.filter((parameter) => isParameterChanged(parameter, baseline)).length,
  );
  const [earlierChoiceMade, setEarlierChoiceMade] = useState(false);
  const [resetConfirm, setResetConfirm] = useState(false);
  const changed = useMemo(
    () =>
      parameters.flatMap((parameter) => {
        if (!isParameterChanged(parameter, baseline)) return [];
        const value = baselineValueFor(parameter, baseline);
        return value === undefined ? [] : [{ parameter, value }];
      }),
    [parameters, baseline],
  );
  const visible = useMemo(() => {
    const searched = filterParameters(parameters, query);
    return changedOnly
      ? searched.filter((parameter) => isParameterChanged(parameter, baseline))
      : searched;
  }, [parameters, query, changedOnly, baseline]);
  const searching = query.trim().length > 0;
  const [showAdvancedGroups, setShowAdvancedGroups] = useState(false);
  // Main settings first in every model; searching or Changed-only
  // shows every match, still with Main settings first.
  const organized = useMemo(() => organizeParameterGroups(visible), [visible]);
  const groups = useMemo(() => {
    const all = [organized.main, ...organized.rest, ...organized.advanced]
      .filter((group) => group.parameters.length > 0);
    if (searching || changedOnly) return all;
    return showAdvancedGroups
      ? all
      : [organized.main, ...organized.rest].filter((group) => group.parameters.length > 0);
  }, [organized, searching, changedOnly, showAdvancedGroups]);
  const advancedGroupCount = useMemo(
    () => organizeParameterGroups(parameters).advanced.length,
    [parameters],
  );

  const renderParameter = (parameter: Parameter) => {
    const isChanged = isParameterChanged(parameter, baseline);
    const slot = slots.get(parameter.name);
    const original = baselineValueFor(parameter, baseline);
    const shownOriginal = original === undefined ? undefined : shownColor(slot, original);
    return (
      <div key={parameter.name}>
        <div className="flex items-start gap-1.5">
          <span
            aria-hidden="true"
            data-changed={isChanged || undefined}
            className={
              "mt-2.5 h-2 w-2 shrink-0 rounded-full " +
              (isChanged ? "bg-amber-300" : "bg-transparent")
            }
          />
          <div className="min-w-0 flex-1">
            {(() => {
              const inactive = inactiveParameterReason(parameter, parameters);
              return (
                <>
                  <fieldset disabled={inactive !== null} className={inactive ? "opacity-50" : undefined}>
                    <ParameterInput
                      param={slot ? { ...parameter, value: shownColor(slot, parameter.value) } : parameter}
                      handleCommit={slot ? (_, value) => onCommit(parameter, pickedColor(slot, value)) : onCommit}
                      originalValue={shownOriginal}
                    />
                  </fieldset>
                  {inactive && (
                    <p className="mt-1 text-[11px] leading-snug text-adam-neutral-400">{inactive}</p>
                  )}
                </>
              );
            })()}
          </div>
          {/* Reset only appears once a value actually differs — an
              inactive icon on every row is noise. */}
          {baseline && isChanged && original !== undefined && (
            <button
              type="button"
              aria-label={`Reset ${parameter.displayName} to its original value`}
              title={`Reset to original (${String(shownOriginal)})`}
              onClick={() => onResetParameter(parameter, original)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-adam-neutral-300 transition-colors hover:bg-adam-neutral-800 hover:text-adam-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
        {isChanged && (
          <span className="sr-only">{parameter.displayName} changed from its original value</span>
        )}
        {searching && parameterSearchMatch(parameter, query) === "description" && (
          <p className="mt-1 pl-3.5">
            <span className="rounded-full bg-adam-neutral-800 px-2 py-0.5 text-[10px] font-medium text-adam-neutral-300">
              Matches description
            </span>
          </p>
        )}
        {parameter.description && (
          <p className="mt-1 break-words pl-3.5 text-[11px] leading-snug text-adam-neutral-400">
            {parameter.description.replace(/use \|[^.]*/i, "Use Add line break for a new line")}
          </p>
        )}
      </div>
    );
  };

  return (
    <section className="p-4" aria-label={readOnly ? "Model parameters (preview, read-only)" : undefined}>
      <fieldset disabled={readOnly} className="m-0 min-w-0 border-0 p-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold text-adam-text-primary">
          Customize
        </h2>
        {baseline && parameters.length > 0 && (
          <button
            type="button"
            disabled={changed.length === 0}
            onClick={() => setResetConfirm(true)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-adam-neutral-700 px-2.5 text-[11px] font-medium text-adam-neutral-200 transition-colors enabled:hover:border-adam-neutral-500 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            {changed.length > 0
              ? `Reset ${changed.length} changed`
              : "Reset all"}
          </button>
        )}
      </div>
      {resetConfirm && changed.length > 0 && (
        <div className="mb-3 rounded-md border border-adam-neutral-700 bg-adam-background-1 px-3 py-2 text-xs text-adam-neutral-300" role="alertdialog" aria-label="Reset changed settings">
          <p>Reset {changed.length} changed {changed.length === 1 ? "setting" : "settings"} to the original? You can undo this in History.</p>
          <div className="mt-1.5 flex gap-3">
            <button type="button" className="min-h-9 font-medium underline underline-offset-4" onClick={() => { setResetConfirm(false); onResetAll(changed); }}>Yes, reset</button>
            <button type="button" className="min-h-9 font-medium underline underline-offset-4" onClick={() => setResetConfirm(false)}>Keep my changes</button>
          </div>
        </div>
      )}
      {changed.length > 0 && (
        <p className="mb-2 text-[11px] text-adam-neutral-400"><span aria-hidden="true" className="text-amber-300">●</span> changed from the original</p>
      )}
      {earlierChangeCount > 0 && !earlierChoiceMade && !readOnly && (
        <div className="mb-3 rounded-md border border-adam-neutral-700 bg-adam-background-1 px-3 py-2 text-xs leading-relaxed text-adam-neutral-300" role="status">
          <p>
            You changed {earlierChangeCount} {earlierChangeCount === 1 ? "setting" : "settings"} on
            this model earlier — saved on this browser, so they are still here.
          </p>
          <div className="mt-1.5 flex gap-3">
            <button
              type="button"
              className="min-h-9 font-medium text-adam-text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
              onClick={() => setEarlierChoiceMade(true)}
            >
              Keep my changes
            </button>
            <button
              type="button"
              className="min-h-9 font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
              onClick={() => {
                setEarlierChoiceMade(true);
                setResetConfirm(true);
              }}
            >
              Reset to original
            </button>
          </div>
        </div>
      )}
      {parameters.length === 0 ? (
        <p className="text-xs leading-relaxed text-adam-neutral-400">
          This model has no settings to change. Advanced project files below let experienced users edit its code.
        </p>
      ) : (
        <>
          {parameters.length >= SEARCH_THRESHOLD && (
            <div className="mb-3">
              <label className="relative block">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-adam-neutral-400"
                  aria-hidden="true"
                />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search settings"
                  aria-label="Search settings"
                  className="h-11 border-adam-neutral-700 bg-adam-background-1 pl-9 pr-11 text-sm"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear parameter search"
                    onClick={() => setQuery("")}
                    className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-adam-neutral-300 hover:text-adam-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {baseline && (
                  <button
                    type="button"
                    aria-pressed={changedOnly}
                    onClick={() => setChangedOnly((value) => !value)}
                    className={
                      "inline-flex min-h-9 items-center rounded-full border px-3 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue " +
                      (changedOnly
                        ? "border-amber-300/60 bg-amber-300/20 text-brepia-warning-soft"
                        : "border-adam-neutral-700 text-adam-neutral-200 hover:border-adam-neutral-500")
                    }
                  >
                    Changed only{changed.length > 0 ? ` (${changed.length})` : ""}
                  </button>
                )}
                {(searching || changedOnly) && (
                  <p role="status" className="text-[11px] text-adam-neutral-400">
                    Showing {visible.length} settings
                  </p>
                )}
              </div>
            </div>
          )}
          {visible.length === 0 ? (
            <div className="text-xs leading-relaxed text-adam-neutral-400">
              <p>
                {changedOnly && !searching
                  ? "No settings differ from the original values yet."
                  : `No settings match “${query.trim()}”.`}
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setChangedOnly(false);
                }}
                className="mt-2 min-h-9 font-medium text-adam-neutral-200 underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
              >
                Clear search and filters
              </button>
            </div>
          ) : groups.length === 0 && advancedGroupCount > 0 && !showAdvancedGroups ? (
            <p className="text-xs leading-relaxed text-adam-neutral-400">
              This model only has advanced settings.
            </p>
          ) : (
            <>
            {!readOnly && (() => {
              const width = parameters.find((parameter) =>
                (parameter.type === "number" || parameter.type === undefined) &&
                /\b(width|diameter)\b/i.test(`${parameter.name} ${parameter.displayName}`) &&
                !/manual|insert|inner|wall/i.test(`${parameter.name} ${parameter.displayName}`));
              if (!width || typeof width.value !== "number") return null;
              const step = Math.max(1, Math.round(width.value * 0.1));
              return (
                <div className="mb-2 flex flex-wrap gap-2" aria-label="Quick changes">
                  <button type="button" className="min-h-9 rounded-full border border-adam-neutral-600 px-3 text-[11px] font-medium" onClick={() => onCommit(width, width.value as number + step)}>Make it wider</button>
                  <button type="button" className="min-h-9 rounded-full border border-adam-neutral-600 px-3 text-[11px] font-medium" onClick={() => onCommit(width, Math.max(1, (width.value as number) - step))}>Make it narrower</button>
                </div>
              );
            })()}
            <div className="flex flex-col gap-2">
              {groups.map((group, groupIndex) => {
                return (
                  <details
                    key={group.name || "general"}
                    open={
                      searching ||
                      changedOnly ||
                      (openGroups
                        ? openGroups.has(group.name)
                        : groupIndex === 0)
                    }
                    onToggle={(event) => {
                      if (searching || changedOnly) return;
                      const isOpen = event.currentTarget.open;
                      setOpenGroups((current) => {
                        const next = new Set(
                          current ??
                            groups
                              .filter((_, index) => index === 0)
                              .map((entry) => entry.name),
                        );
                        if (isOpen) next.add(group.name);
                        else next.delete(group.name);
                        return next;
                      });
                    }}
                    className="brepia-parameter-group group border border-adam-neutral-700/70"
                  >
                    <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2 text-xs font-semibold text-adam-text-primary [&::-webkit-details-marker]:hidden">
                      <span
                        aria-hidden="true"
                        className="shrink-0 text-adam-neutral-300 transition-transform group-open:rotate-90"
                      >
                        ▸
                      </span>
                      <span className="break-words">
                        {group.name || "General"}
                      </span>
                    </summary>
                    <div className="flex flex-col gap-4 px-3 pb-3 pt-1">
                      {group.parameters.map(renderParameter)}
                    </div>
                  </details>
                );
              })}
            </div>
            </>
          )}
          {advancedGroupCount > 0 && !searching && !changedOnly && (
            <button
              type="button"
              aria-expanded={showAdvancedGroups}
              onClick={() => setShowAdvancedGroups((value) => !value)}
              className="mt-3 min-h-9 text-[11px] font-medium text-adam-neutral-300 underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-adam-blue"
            >
              {showAdvancedGroups
                ? "Hide advanced settings"
                : `Show advanced settings (${advancedGroupCount} ${advancedGroupCount === 1 ? "group" : "groups"} not needed for the current choices)`}
            </button>
          )}
        </>
      )}
      </fieldset>
    </section>
  );
}
