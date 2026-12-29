import type { Parameter } from "@shared/types";

export type PaletteSlot = { automatic: string; selected: string };

type Row = [string, string[]];
function validRow(row: unknown, size: number): row is Row {
  return Array.isArray(row) && row.length === 2 && typeof row[0] === "string" &&
    Array.isArray(row[1]) && row[1].length === size &&
    row[1].every((v: unknown) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v));
}

/**
 * Opt-in SCAD lookup table, e.g.
 * // @brepia-palette style manual body_color
 * shades = [["base",["#FF0000"]],["sea",["#005588"]]];
 * The first row contains the literals that mean "follow the selector".
 * Read only literal JSON arrays. Never evaluate expressions or rewrite source
 * on selection: history, shared links and resets need the raw parameters.
 */
export function paletteSlots(source: string, parameters: Parameter[]) {
  const slots = new Map<string, PaletteSlot>();
  if (!source.includes("@brepia-palette")) return slots;
  const values = new Map(parameters.map(p => [p.name, p.value]));
  const table = /^[ \t]*\/\/[ \t]*@brepia-palette[ \t]+([\w \t]+)\r?\n[ \t]*\w+[ \t]*=[ \t]*(\[[^;]*);/gm;
  for (const match of source.matchAll(table)) {
    const [selector, manual, ...fields] = match[1].trim().split(/\s+/);
    const key = values.get(selector);
    if (values.get(manual) !== false || typeof key !== "string" || !fields.length) continue;
    let rows: unknown;
    try {
      rows = JSON.parse(match[2]);
    } catch {
      continue;
    }
    if (!Array.isArray(rows) || !rows.every((r): r is Row => validRow(r, fields.length))) continue;
    const active = rows.find(row => row[0] === key);
    if (!active) continue;
    fields.forEach((field, index) => {
      if (typeof values.get(field) === "string") {
        slots.set(field, { automatic: rows[0][1][index], selected: active[1][index] });
      }
    });
  }
  return slots;
}

export function shownColor(slot: PaletteSlot | undefined, value: Parameter["value"]) {
  return slot && slot.automatic === value ? slot.selected : value;
}

// A deliberate pick of the first row's RGB on a different theme must not
// become "auto". OpenSCAD accepts the identical opaque #RRGGBBFF literal.
// Reset uses the original six-digit value directly, bypassing this conversion.
export function pickedColor(slot: PaletteSlot | undefined, value: Parameter["value"]) {
  return slot && value === slot.automatic && slot.selected !== value ? value + "FF" : value;
}
