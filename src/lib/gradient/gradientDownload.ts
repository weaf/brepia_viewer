import {unzipSync} from 'fflate';
/** Validate the actual worker archive before exposing a download action. */
export async function validateGradientArchive(blob: unknown): Promise<void> {
 if (!(blob instanceof Blob) || blob.size < 4) throw Error("Gradient export returned no valid 3MF archive. Try again.");
 try {
  const bytes=new Uint8Array(await blob.arrayBuffer());
  if(bytes[0]!==0x50||bytes[1]!==0x4b||bytes[2]!==3||bytes[3]!==4)throw Error('Not ZIP');
  const required=['[Content_Types].xml','_rels/.rels','3D/3dmodel.model','Metadata/project_settings.config'];
  const entries=unzipSync(bytes,{filter:file=>required.includes(file.name)});
  if(required.some(name=>!entries[name]?.length))throw Error('Missing 3MF entries');
 } catch { throw Error("Gradient export returned an invalid 3MF archive. Try again."); }
}
export function gradientFilename(title:string,suffix:string):string {
 // Filenames must not contain path separators or control characters.
 // eslint-disable-next-line no-control-regex
 const base=title.normalize('NFKC').replace(/[\\/<>:"|?*\x00-\x1f\x7f]/g,'-').replace(/^[.\s]+|[.\s]+$/g,'').slice(0,100).replace(/[.\s]+$/g,'')||'model';
 return base+'-'+suffix+'.3mf';
}

export type GradientThreeMfExport = {
 source: Blob | undefined;
 physicalStl: Blob | null | undefined;
 available: boolean;
 nozzle: number;
 lineWidth: number;
 getArchive: () => Promise<Blob>;
};
export function isThreeMfFormat(format:string):boolean{
 return format==='3mf'||format==='orca3mf'||format==='orcaparts3mf';
}
