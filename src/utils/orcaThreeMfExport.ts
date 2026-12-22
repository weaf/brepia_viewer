import { zipSync } from 'fflate';
import {decodePaint,type PaintTree} from '../lib/gradient/hierarchicalPaint/paintTree';
import { parseColoredOff, type ParsedOff } from './offParser';

/**
 * Orca/Bambu 3MF color project, derived from the same colored OFF geometry
 * used for OpenSCAD preview. No viewer-only centering or rotation is applied.
 *
 * All unique OpenSCAD colors are preserved independently of the physical
 * printer's nozzle count in the standard 3MF color group. Orca-specific
 * paint_color encodes virtual filament indices (NOT RGB) for the subset
 * OrcaSlicer's painting tool can address. Its matching palette goes in
 * Metadata/project_settings.config. Neither channel identifies real spools:
 * users must map filament colors to their available nozzles before printing.
 */
const encoder = new TextEncoder();
// The painting tool supports sixteen virtual filaments. This is NOT a limit
// on the RGB colors stored in standard 3MF geometry or on exporting a model.
const MAX_SLICER_PAINT_FILAMENTS = 16;
const MAX_OFF_CHARACTERS = 80_000_000;
const MAX_TRIANGLES = 1_000_000;
const UNCOLORED_PLACEHOLDER = '#A0A0A0';

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  }[char] as string));
}

function toHexByte(value: number): string {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error('OpenSCAD OFF contains an invalid face color.');
  }
  return Math.round(value * 255).toString(16).padStart(2, '0').toUpperCase();
}

export function explicitFaceColor(
  color: [number, number, number, number] | null,
): string | null {
  if (!color) return null;
  const [r, g, b, alpha] = color;
  // alpha controls visualization, not the choice of opaque print filament
  void toHexByte(alpha);
  const hex = `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
  // The OpenSCAD WASM manifold backend paints otherwise uncolored surfaces
  // with these scheme defaults. They are not user-selected print filaments.
  if (hex === '#F9D72C' || hex === '#9DCB51') return null;
  return hex;
}

function paintCode(slot: number): string {
  if (slot === 1) return '4';
  if (slot === 2) return '8';
  if (slot >= 3 && slot <= MAX_SLICER_PAINT_FILAMENTS) {
    return `${(slot - 3).toString(16).toUpperCase()}C`;
  }
  throw new Error('Unsupported OrcaSlicer filament slot.');
}

const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="application/octet-stream"/></Types>`;
const relationships = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;

/**
 * The result is a color-preserving 3MF PROJECT, not a pre-sliced print.
 * There is no nozzle-dependent limit on colors in the file. Orca painting
 * metadata is included only for palettes its painting tool can represent.
 */
export function exportColoredOffAsOrcaThreeMf(offText: string, title: string): Blob {
  if (offText.length > MAX_OFF_CHARACTERS) {
    throw new Error('Color geometry is too large to export safely in this browser.');
  }
  const parsed = parseColoredOff(offText);
  return exportParsedMesh(parsed, title);
}

/**
 * Generic (non-Orca) 3MF: the same geometry and the same standard 3MF
 * material color group as the Orca export, but without Orca-specific
 * paint_color filament painting or project settings. Colors are in the
 * file; whether a slicer turns them into filament assignments is up to
 * that slicer.
 */
export function exportColoredOffAsStandardThreeMf(offText: string, title: string): Blob {
  if (offText.length > MAX_OFF_CHARACTERS) {
    throw new Error('Color geometry is too large to export safely in this browser.');
  }
  const parsed = parseColoredOff(offText);
  return exportParsedMesh(parsed, title, undefined, true);
}

/** Explicit spool identities, including identical RGBs, retain their own slots.
 * Only the established sixteen-slot encoder is used. Legacy callers are unchanged. */
export type PhysicalPaintMapping = {
  filaments: { id: string; color: string }[];
  faceFilamentIds: string[];
  facePaintCodes?: string[];
};
export function physicalPaintExportIssue(filaments: PhysicalPaintMapping['filaments']): string | null {
  if (filaments.length > MAX_SLICER_PAINT_FILAMENTS) return 'Physical export supports at most 16 paint slots; all configured filament identities must be retained. Reduce selected physical filaments explicitly; no target-color fallback is generated.';
  if (filaments.length < 2 || new Set(filaments.map(f => f.id)).size !== filaments.length || filaments.some(f => !f.id || !/^#[0-9a-f]{6}$/i.test(f.color))) return 'Invalid physical filament identities or colors.';
  return null;
}
export function exportPhysicalMeshAsOrcaThreeMf(mesh: ParsedOff, title: string, mapping: PhysicalPaintMapping): Blob {
  const issue = physicalPaintExportIssue(mapping.filaments);
  if (issue) throw new Error(issue);
  if (mapping.faceFilamentIds.length !== mesh.faces.length) throw new Error('Physical face identity count does not match geometry.');
  if(mapping.facePaintCodes){
    if(mapping.facePaintCodes.length!==mesh.faces.length)throw Error('Physical paint code count does not match geometry.');
    const slots=new Map(mapping.filaments.map((f,i)=>[f.id,i+1]));
    let chars=0;
    for(let i=0;i<mapping.facePaintCodes.length;i++){
      const code=mapping.facePaintCodes[i];
      if(typeof code!=='string'||(chars+=code.length)>4_000_000)throw Error('Physical paint code budget exceeded.');
      const stack:PaintTree[]=[decodePaint(code)];let found=false;
      while(stack.length){
        const t=stack.pop()!;
        if('state' in t){
          if(t.state<1||t.state>mapping.filaments.length)throw Error('Invalid physical paint slot.');
          if(t.state===slots.get(mapping.faceFilamentIds[i]))found=true;
        }else stack.push(...t.children);
      }
      if(!found)throw Error('Representative filament does not occur in paint tree.');
    }
  }
  return exportParsedMesh(mesh, title, mapping);
}
function exportParsedMesh(parsed: ParsedOff, title: string, physical?: PhysicalPaintMapping, standardOnly = false): Blob {
  if (!parsed.vertices.length || !parsed.faces.length) {
    throw new Error('OpenSCAD OFF has no printable triangles.');
  }
  if (parsed.faces.length > MAX_TRIANGLES) {
    throw new Error('Model contains too many triangles for browser color export.');
  }

  const faceColors = parsed.faces.map((face) => explicitFaceColor(physical ? null : face.color));
  const hasUncoloredFaces = faceColors.some((color) => color === null);
  const palette: string[] = hasUncoloredFaces ? [UNCOLORED_PLACEHOLDER] : [];
  const slotForColor = new Map<string, number>();

  // When every face has an explicit color, the first one becomes slot 1.
  // Otherwise slot 1 is reserved for the neutral uncolored placeholder.
  for (const color of faceColors) {
    if (color === null || slotForColor.has(color)) continue;
    palette.push(color);
    slotForColor.set(color, palette.length);
  }

  if (physical) {
    palette.splice(0, palette.length, ...physical.filaments.map(f => f.color.toUpperCase()));
  }
  const physicalSlots = new Map(physical?.filaments.map((f, i) => [f.id, i + 1]));

  for (const face of parsed.faces) {
    if (face.vertices.length !== 3 || face.vertices.some(i => !Number.isInteger(i) || i < 0 || i >= parsed.vertices.length)) throw new Error('Invalid mesh face.');
  }
  for (const vertex of parsed.vertices) {
    if (vertex.some((coordinate) => !Number.isFinite(coordinate))) {
      throw new Error('OpenSCAD OFF contains invalid vertex coordinates.');
    }
  }

  const vertices = parsed.vertices.map(([x, y, z]) =>
    `<vertex x="${x}" y="${y}" z="${z}"/>`,
  ).join('');

  const hasDeclaredColors = !!physical || slotForColor.size > 0;
  // Never silently assign an unsupported paint index to a different filament.
  // For more than sixteen distinct colors, keep every RGB face in the standard
  // 3MF material group, but omit Orca-specific filament/painting metadata.
  const hasSlicerPainting = !standardOnly && hasDeclaredColors &&
    palette.length <= MAX_SLICER_PAINT_FILAMENTS;
  const triangles = parsed.faces.map((face, index) => {
    const [v1, v2, v3] = face.vertices;
    const color = faceColors[index];
    const slot = physical ? physicalSlots.get(physical.faceFilamentIds[index]) : color === null ? 1 : slotForColor.get(color);
    if (!slot) throw new Error('An OpenSCAD face has no filament mapping.');
    const standardColor = hasDeclaredColors
      ? ` pid="2" p1="${slot - 1}" p2="${slot - 1}" p3="${slot - 1}"`
      : '';
    const paintColor = hasSlicerPainting && (physical || color !== null)
      ? ` paint_color="${physical?.facePaintCodes?.[index]??paintCode(slot)}"`
      : '';
    return `<triangle v1="${v1}" v2="${v2}" v3="${v3}"${standardColor}${paintColor}/>`;
  }).join('');

  const materialNamespace = hasDeclaredColors
    ? ' xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02" requiredextensions="m"'
    : '';
  const colorGroup = hasDeclaredColors
    ? `<m:colorgroup id="2">${palette.map((hex) => `<m:color color="${hex}FF"/>`).join('')}</m:colorgroup>`
    : '';
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"${materialNamespace}>
<metadata name="Title">${escapeXml(title)}</metadata>
<metadata name="Application">Brepia Viewer</metadata>
<resources>${colorGroup}<object id="1" type="model" name="${escapeXml(title)}"><mesh><vertices>${vertices}</vertices><triangles>${triangles}</triangles></mesh></object></resources>
<build><item objectid="1"/></build>
</model>`;

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': encoder.encode(contentTypes),
    '_rels/.rels': encoder.encode(relationships),
    '3D/3dmodel.model': encoder.encode(model),
  };

  if (hasSlicerPainting) {
    // The full logical palette is available to Orca even if the selected
    // printer has fewer physical nozzles. This is not a physical spool map.
    // This is only a suggested RGB palette and provisional material type.
    // The user must choose actual filament profiles and verify availability.
    const settings = {
      filament_colour: palette,
      filament_type: palette.map(() => 'PLA'),
      filament_settings_id: palette.map(() => 'Generic PLA'),
    };
    files['Metadata/project_settings.config'] = encoder.encode(JSON.stringify(settings));
    files['Metadata/model_settings.config'] = encoder.encode(
      '<?xml version="1.0" encoding="UTF-8"?><config><object id="1"><metadata key="extruder" value="1"/></object></config>',
    );
  }

  if (physical) {
    files['Metadata/brepia_physical_filaments.json'] = encoder.encode(JSON.stringify({
      format: 'brepia-physical-slots-v1',
      slots: physical.filaments.map((f, i) => ({ slot: i + 1, filamentId: f.id, color: f.color.toUpperCase() })),
      notice: 'Map these identities to actual spools and profiles in the slicer. No printability claim.',
    }));
  }
  const archive = zipSync(files, { level: 6 });
  return new Blob([archive], { type: 'model/3mf' });
}

/** A single build item with closed normal parts, one per used physical slot.
 * All coordinates and face identities are from the physical preview result.
 * No facet paint is present, and no virtual filament slots are introduced. */
export function exportPhysicalVolumeThreeMf(result: import('../lib/gradient/fadeVolumes').FadeVolumeAssignment,title:string):Blob{
 const issue=physicalPaintExportIssue(result.filaments);if(issue)throw Error(issue);
 const palette=result.filaments.map(f=>f.color.toUpperCase()),slots=new Map(result.filaments.map((f,i)=>[f.id,i+1]));
 const leaves:string[]=[],components:string[]=[],settings:string[]=[];const used=new Set<string>();
 let nv=0,nf=0;
 for(const part of result.materialVolumes){
  const slot=slots.get(part.filamentId);
  if(!slot||used.has(part.filamentId)||part.firstVertex!==nv||part.firstFace!==nf||!Number.isSafeInteger(part.vertexCount)||!Number.isSafeInteger(part.faceCount)||part.vertexCount<4||part.faceCount<4)throw Error('Invalid physical volume mapping.');
  used.add(part.filamentId);
  const id=slot+2,name=escapeXml(title+' – filament '+slot);
  const vertices=result.mesh.vertices.slice(nv,nv+part.vertexCount);
  const faces=result.mesh.faces.slice(nf,nf+part.faceCount);
  if(vertices.length!==part.vertexCount||faces.length!==part.faceCount||vertices.some(v=>v.some(x=>!Number.isFinite(x))))throw Error('Invalid physical volume geometry.');
  const vs=vertices.map(([x,y,z])=>'<vertex x="'+x+'" y="'+y+'" z="'+z+'"/>').join('');
  const ts=faces.map((f,i)=>{
   if(result.faceFilamentIds[nf+i]!==part.filamentId||f.vertices.some(v=>!Number.isInteger(v)||v<nv||v>=nv+part.vertexCount))throw Error('Invalid physical volume face mapping.');
   const [a,b,c]=f.vertices.map(v=>v-nv);
   return '<triangle v1="'+a+'" v2="'+b+'" v3="'+c+'" pid="2" p1="'+(slot-1)+'" p2="'+(slot-1)+'" p3="'+(slot-1)+'"/>';
  }).join('');
  leaves.push('<object id="'+id+'" type="model" name="'+name+'"><mesh><vertices>'+vs+'</vertices><triangles>'+ts+'</triangles></mesh></object>');
  components.push('<component objectid="'+id+'"/>');
  settings.push('<part id="'+id+'" subtype="normal_part"><metadata key="name" value="'+name+'"/><metadata key="extruder" value="'+slot+'"/></part>');
  nv+=part.vertexCount;nf+=part.faceCount;
 }
 if(!leaves.length||nv!==result.mesh.vertices.length||nf!==result.mesh.faces.length||nf!==result.faceFilamentIds.length)throw Error('Incomplete physical volume mapping.');
 const name=escapeXml(title),colors='<m:colorgroup id="2">'+palette.map(c=>'<m:color color="'+c+'FF"/>').join('')+'</m:colorgroup>';
 const xml='<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02" requiredextensions="m"><metadata name="Title">'+name+'</metadata><metadata name="Application">Brepia Viewer</metadata><resources>'+colors+leaves.join('')+'<object id="1" type="model" name="'+name+'"><components>'+components.join('')+'</components></object></resources><build><item objectid="1"/></build></model>';
 const config='<?xml version="1.0" encoding="UTF-8"?><config><object id="1"><metadata key="name" value="'+name+'"/><metadata key="extruder" value="1"/>'+settings.join('')+'</object></config>';
 const files:Record<string,Uint8Array>={
  '[Content_Types].xml':encoder.encode(contentTypes),'_rels/.rels':encoder.encode(relationships),'3D/3dmodel.model':encoder.encode(xml),
  'Metadata/model_settings.config':encoder.encode(config),
  'Metadata/project_settings.config':encoder.encode(JSON.stringify({filament_colour:palette,filament_type:palette.map(()=> 'PLA'),filament_settings_id:palette.map(()=> 'Generic PLA')})),
  'Metadata/brepia_physical_filaments.json':encoder.encode(JSON.stringify({format:'brepia-physical-slots-v1',slots:result.filaments.map((f,i)=>({slot:i+1,filamentId:f.id,color:f.color.toUpperCase()})),notice:'Map these identities to actual spools and profiles in the slicer. No printability claim.'}))
 };
 return new Blob([zipSync(files,{level:6})],{type:'model/3mf'});
}
