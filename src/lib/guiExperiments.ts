/**
 * Opt-in GUI layout experiments, toggled from the Experimental (flask) menu.
 *
 * Every experiment defaults to off and only changes layout/presentation —
 * never model data, export paths or compile behaviour — so the standard UI
 * is untouched until the user explicitly enables one. Choices persist in
 * localStorage so an experiment can be lived with across visits and compared
 * against the default by toggling it back off.
 */
export type GuiExperimentId =
  | "parametersFirst"
  | "viewerFirst"
  | "compactGallery"
  | "compactHeader";

export type GuiExperiments = Record<GuiExperimentId, boolean>;

export const GUI_EXPERIMENT_DEFINITIONS: readonly {
  id: GuiExperimentId;
  name: string;
  description: string;
}[] = [
  {
    id: "parametersFirst",
    name: "Parameters first",
    description:
      "Show model parameters above the source editor, so tweaking comes before code.",
  },
  {
    id: "viewerFirst",
    name: "Viewer-first workspace",
    description:
      "Give the 3D view more room and narrow the side panel; taller viewer when scroll is locked on mobile.",
  },
  {
    id: "compactGallery",
    name: "Compact gallery grid",
    description: "More, smaller model cards per row in the gallery.",
  },
  {
    id: "compactHeader",
    name: "Compact editor header",
    description:
      "One icon-only header row in the editor, leaving more height for the model.",
  },
];

export const DEFAULT_GUI_EXPERIMENTS: GuiExperiments = {
  parametersFirst: false,
  viewerFirst: false,
  compactGallery: false,
  compactHeader: false,
};

export const GUI_EXPERIMENTS_STORAGE_KEY = "brepia-gui-experiments";

/**
 * Parse a stored value fail-closed: anything missing, malformed, from an
 * older experiment set, or not exactly `true` leaves that experiment off.
 */
export function parseGuiExperiments(value: string | null): GuiExperiments {
  if (!value) return { ...DEFAULT_GUI_EXPERIMENTS };
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return { ...DEFAULT_GUI_EXPERIMENTS };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ...DEFAULT_GUI_EXPERIMENTS };
  }
  const record = parsed as Record<string, unknown>;
  const result = { ...DEFAULT_GUI_EXPERIMENTS };
  for (const { id } of GUI_EXPERIMENT_DEFINITIONS) {
    result[id] = record[id] === true;
  }
  return result;
}

export function loadGuiExperiments(
  storage: Pick<Storage, "getItem"> | undefined =
    typeof window === "undefined" ? undefined : window.localStorage,
): GuiExperiments {
  try {
    return parseGuiExperiments(storage?.getItem(GUI_EXPERIMENTS_STORAGE_KEY) ?? null);
  } catch {
    // Storage may be unavailable (private mode); experiments stay off.
    return { ...DEFAULT_GUI_EXPERIMENTS };
  }
}

export function saveGuiExperiments(
  experiments: GuiExperiments,
  storage: Pick<Storage, "setItem"> | undefined =
    typeof window === "undefined" ? undefined : window.localStorage,
): void {
  try {
    storage?.setItem(GUI_EXPERIMENTS_STORAGE_KEY, JSON.stringify(experiments));
  } catch {
    // Best-effort: the choice still applies for this session via state.
  }
}

/** Pure toggle: returns a new state with one experiment set, others kept. */
export function withGuiExperiment(
  current: GuiExperiments,
  id: GuiExperimentId,
  enabled: boolean,
): GuiExperiments {
  return { ...current, [id]: enabled };
}

export function anyGuiExperimentEnabled(experiments: GuiExperiments): boolean {
  return GUI_EXPERIMENT_DEFINITIONS.some(({ id }) => experiments[id]);
}
