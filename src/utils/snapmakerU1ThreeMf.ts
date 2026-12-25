import { unzipSync, zipSync } from 'fflate';

export type SnapmakerU1Nozzle = '0.2' | '0.4';

const decoder = new TextDecoder();
const encoder = new TextEncoder();

// Verified against the installed Snapmaker Orca 2.4.1 process presets.
// A 0.20mm profile designed for a 0.4mm nozzle must not be applied to a
// 0.2mm nozzle. The explicit widths also avoid stale Orca process defaults
// when opening a 3MF originally produced without process settings.
const u1StandardProcesses = {
  '0.2': {
    print_settings_id: '0.12mm Standard @Snapmaker U1 (0.2 nozzle)',
    layer_height: '0.12',
    initial_layer_print_height: '0.14',
    line_width: '0.22',
    initial_layer_line_width: '0.25',
    outer_wall_line_width: '0.22',
    inner_wall_line_width: '0.22',
    sparse_infill_line_width: '0.22',
    top_surface_line_width: '0.22',
    support_line_width: '0.22',
  },
  '0.4': {
    print_settings_id: '0.20mm Standard @Snapmaker U1 (0.4 nozzle)',
    layer_height: '0.2',
    initial_layer_print_height: '0.25',
    line_width: '0.42',
    initial_layer_line_width: '0.5',
    outer_wall_line_width: '0.42',
    inner_wall_line_width: '0.45',
    sparse_infill_line_width: '0.45',
    top_surface_line_width: '0.42',
    support_line_width: '0.42',
  },
} as const;

/** The U1 shortcut must not silently change the width used to plan physical bands. */
export function matchesU1GradientProfile(nozzle:SnapmakerU1Nozzle,profile:{nozzle:number;lineWidth:number}):boolean{
  return Math.abs(profile.nozzle-Number(nozzle))<1e-9&&Math.abs(profile.lineWidth-Number(u1StandardProcesses[nozzle].line_width))<1e-9;
}

/** Add the U1 printer and process profile. Leave the native model and its
 * layout intact so the slicer can arrange parts on the selected bed.
 */
export async function adaptOrca3mfToSnapmakerU1(
  blob: Blob,
  nozzle: SnapmakerU1Nozzle,
): Promise<Blob> {
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const bytes = files['3D/3dmodel.model'];
  if (!bytes) throw new Error('Missing 3MF model.');
  const xml = decoder.decode(bytes);
  let vertices = 0;
  for (const match of xml.matchAll(/<vertex\b([^>]*)\/>/g)) {
    const vertex = ['x','y','z'].map(axis => {
      const value = match[1].match(new RegExp(axis + '="([^"]+)"'));
      return value ? Number(value[1]) : NaN;
    });
    if (vertex.some(x => !Number.isFinite(x))) throw new Error('Invalid 3MF vertex coordinates.');
    vertices++;
  }
  const oldBuild = '<build><item objectid="1"/></build>';
  if (vertices === 0 || !xml.includes(oldBuild)) {
    throw new Error('U1 export requires a native Brepia Orca 3MF.');
  }
  const oldSettings = files['Metadata/project_settings.config']
    ? JSON.parse(decoder.decode(files['Metadata/project_settings.config'])) as Record<string, unknown>
    : {};
  const profile = 'Snapmaker U1 (' + nozzle + ' nozzle)';
  const virtualColors = Array.isArray(oldSettings.filament_colour) ? oldSettings.filament_colour : [];
  const settings = {
    ...oldSettings,
    ...u1StandardProcesses[nozzle],
    printer_model: 'Snapmaker U1',
    printer_settings_id: profile,
    printer_variant: nozzle,
    printer_technology: 'FFF',
    print_compatible_printers: [profile],
    nozzle_diameter: [nozzle,nozzle,nozzle,nozzle],
    filament_settings_id: Array(virtualColors.length || 1).fill('Generic PLA @U1 ' + nozzle + ' nozzle'),
  };
  files['Metadata/project_settings.config'] = encoder.encode(JSON.stringify(settings));
  return new Blob([zipSync(files,{level:6})],{type:'model/3mf'});
}
