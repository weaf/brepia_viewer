export const OPENSCAD_EXPORT_FORMATS = [
  { id: 'stl', label: '.STL', description: 'Single color only — model colors are lost; works in every slicer', mimeType: 'model/stl', exportFormat: 'binstl', enabled: true },
  { id: 'off', label: '.OFF', description: 'Mesh with per-face colors; few slicers read it', mimeType: 'application/octet-stream', exportFormat: 'off', enabled: true },
  { id: 'wrl', label: '.WRL', description: 'VRML scene for 3D viewers, not for printing', mimeType: 'model/vrml', exportFormat: 'wrl', enabled: true },
  { id: 'amf', label: '.AMF', description: 'Mesh with color support; rarely used by slicers', mimeType: 'application/x-amf', exportFormat: 'amf', enabled: true },
  { id: '3mf', label: '.3MF', description: 'Generic 3MF with standard color data; opens in most slicers, filament assignment depends on the slicer', mimeType: 'model/3mf', exportFormat: '3mf', enabled: true },
  { id: 'orca3mf', label: 'Orca Color .3MF', description: 'For Orca Slicer: model colors as filament painting on one object; map filaments in the slicer', mimeType: 'model/3mf', exportFormat: '3mf', enabled: true },
  { id: 'orcaparts3mf', label: 'Orca Parts .3MF', description: 'For Orca Slicer: separate colored parts when possible; colors survive splitting', mimeType: 'model/3mf', exportFormat: '3mf', enabled: true },
  { id: 'csg', label: '.CSG', description: 'OpenSCAD CSG tree, for debugging', mimeType: 'text/plain', exportFormat: 'csg', enabled: true },
  { id: 'dxf', label: '.DXF', description: '2D projection outline, e.g. for laser cutting', mimeType: 'application/dxf', exportFormat: 'dxf', enabled: true },
  { id: 'svg', label: '.SVG', description: '2D vector drawing of the projection', mimeType: 'image/svg+xml', exportFormat: 'svg', enabled: true },
  { id: 'pdf', label: '.PDF', description: 'Not enabled in this WASM build', mimeType: 'application/pdf', exportFormat: 'pdf', enabled: false },
  { id: 'png', label: '.PNG', description: 'Not enabled in this WASM build', mimeType: 'image/png', exportFormat: 'png', enabled: false },
  { id: 'echo', label: '.ECHO', description: 'Echo output from the last compile, for debugging', mimeType: 'text/plain', exportFormat: 'echo', enabled: true },
  { id: 'ast', label: '.AST', description: 'Parsed source tree, for debugging', mimeType: 'text/plain', exportFormat: 'ast', enabled: true },
  { id: 'term', label: '.TERM', description: 'Simplified CSG terms, for debugging', mimeType: 'text/plain', exportFormat: 'term', enabled: true },
  { id: 'nef3', label: '.NEF3', description: 'OpenCSG geometry dump, for debugging', mimeType: 'application/octet-stream', exportFormat: 'nef3', enabled: true },
  { id: 'nefdbg', label: '.NEFDBG', description: 'OpenCSG debug geometry dump', mimeType: 'application/octet-stream', exportFormat: 'nefdbg', enabled: true },
  { id: 'param', label: '.PARAM', description: 'Parameter values as JSON, to reuse the same settings', mimeType: 'application/json', exportFormat: 'param', enabled: true },
  { id: 'pov', label: '.POV', description: 'Scene file for POV-Ray rendering, not for printing', mimeType: 'application/x-pov', exportFormat: 'pov', enabled: true },
] as const;

export type OpenScadExportFormat = (typeof OPENSCAD_EXPORT_FORMATS)[number]['id'];
export type EnabledOpenScadExportFormat = Extract<
  (typeof OPENSCAD_EXPORT_FORMATS)[number],
  { enabled: true }
>['id'];

/** Formats shown first in the export menu, under "For printing". */
export const PRINTING_EXPORT_FORMAT_IDS = ['stl', '3mf', 'orca3mf', 'orcaparts3mf'] as const;

/**
 * Enabled formats that are not printing formats. The export menu keeps these
 * (including debug output such as .NEFDBG/.AST/.TERM/.ECHO) under a collapsed
 * "Other formats" submenu so the printing path stays uncluttered.
 */
export function otherExportFormats() {
  const printing = new Set<string>(PRINTING_EXPORT_FORMAT_IDS);
  return OPENSCAD_EXPORT_FORMATS.filter(
    (format): format is Extract<(typeof OPENSCAD_EXPORT_FORMATS)[number], { enabled: true }> =>
      format.enabled && !printing.has(format.id),
  );
}

export function isOpenScadExportFormat(value: string): value is EnabledOpenScadExportFormat {
  return OPENSCAD_EXPORT_FORMATS.some((format) => format.id === value && format.enabled);
}

export function getOpenScadExportFormat(value: string) {
  const format = OPENSCAD_EXPORT_FORMATS.find((item) => item.id === value);
  if (!format || !format.enabled) {
    throw new Error(`Unsupported OpenSCAD export format: ${value}`);
  }
  return format;
}

/** Printing formats that get guidance text in the Export menu. */
export type PrintingExportFormatId = (typeof PRINTING_EXPORT_FORMAT_IDS)[number];

export interface ExportGuidance {
  /** The one choice marked "Recommended" at the top of the menu. */
  recommended: boolean;
  /** One sentence on the color/slicer consequence of choosing it. */
  description: string;
}

/**
 * Guidance for the "For printing" choices. Every 3MF variant carries the
 * model colors: plain .3MF as standard 3MF color data (generic; whether a
 * slicer turns that into filament assignments is up to the slicer), the
 * Orca variants additionally as Orca filament painting / part extruders,
 * and Snapmaker U1 as the Orca variant plus U1 printer/process metadata.
 * Only .STL drops colors. The recommendation preserves filament
 * assignment: the gradient archive with a gradient active, Orca Color
 * for a colored model, generic .3MF otherwise.
 */
export function printingExportGuidance(
  formatId: PrintingExportFormatId,
  gradientActive: boolean,
  hasModelColors = false,
): ExportGuidance {
  switch (formatId) {
    case '3mf':
      return {
        recommended: gradientActive || !hasModelColors,
        description: gradientActive
          ? 'Physical gradient colors as separate filaments; verify material profiles in your slicer'
          : 'Generic 3MF with standard color data; opens in most slicers, filament assignment depends on the slicer',
      };
    case 'stl':
      return {
        recommended: false,
        description:
          'Single color only — model colors are lost; works in every slicer',
      };
    case 'orca3mf':
      return {
        recommended: !gradientActive && hasModelColors,
        description:
          'For Orca Slicer: model colors as filament painting on one object; map filaments in the slicer',
      };
    case 'orcaparts3mf':
      return {
        recommended: false,
        description:
          'For Orca Slicer: separate colored parts when possible; colors survive splitting',
      };
  }
}
