import {describe,expect,it} from 'vitest';
import {unzipSync} from 'fflate';
import {exportColoredOffAsOrcaThreeMf} from './orcaThreeMfExport';
import {exportColoredOffAsOrcaPartsThreeMf} from './orcaSplitSafeThreeMf';
import {adaptOrca3mfToSnapmakerU1} from './snapmakerU1ThreeMf';

const source = [
  'OFF','8 8 0',
  '-10 -5 -3','-8 -5 -3','-9 -3 -3','-9 -4 -1',
  '10 5 0','12 5 0','11 7 0','11 6 2',
  '3 0 2 1 255 0 0 255','3 0 1 3 255 0 0 255',
  '3 1 2 3 255 0 0 255','3 2 0 3 255 0 0 255',
  '3 4 6 5 0 0 255 255','3 4 5 7 0 0 255 255',
  '3 5 6 7 0 0 255 255','3 6 4 7 0 0 255 255',
].join('\n');
async function unpack(blob:Blob) {
 const entries=unzipSync(new Uint8Array(await blob.arrayBuffer()));
 return {xml:new TextDecoder().decode(entries['3D/3dmodel.model']),
  cfg:JSON.parse(new TextDecoder().decode(entries['Metadata/project_settings.config']))};
}
describe('U1 3MF export',()=>{
 it.each(['0.2','0.4'] as const)('applies the %s nozzle profile but preserves vertices, triangles and colors',async nozzle=>{
  const original=await unpack(exportColoredOffAsOrcaThreeMf(source,'Test'));
  const targeted=await unpack(await adaptOrca3mfToSnapmakerU1(exportColoredOffAsOrcaThreeMf(source,'Test'),nozzle));
  expect(targeted.cfg.printer_model).toBe('Snapmaker U1');
  expect(targeted.cfg.printer_settings_id).toBe('Snapmaker U1 ('+nozzle+' nozzle)');
  expect(targeted.cfg.print_settings_id).toBe(nozzle === '0.4'
    ? '0.20mm Standard @Snapmaker U1 (0.4 nozzle)'
    : '0.12mm Standard @Snapmaker U1 (0.2 nozzle)');
  expect(targeted.cfg.layer_height).toBe(nozzle === '0.4' ? '0.2' : '0.12');
  expect(targeted.cfg.line_width).toBe(nozzle === '0.4' ? '0.42' : '0.22');
  expect(Number(targeted.cfg.line_width)).toBeGreaterThan(Number(nozzle));
  expect(targeted.cfg.filament_colour).toEqual(original.cfg.filament_colour);
  expect(targeted.cfg.nozzle_diameter).toEqual([nozzle,nozzle,nozzle,nozzle]);
  expect(targeted.xml).toBe(original.xml);
 });
 it.each([
  ['X', '410 5 0', '412 5 0', '411 7 0', '411 6 2'],
  ['Y', '10 405 0', '12 405 0', '11 407 0', '11 406 2'],
  ['Z', '10 5 400', '12 5 400', '11 7 400', '11 6 402'],
 ])('keeps a multipart layout spanning more than 270 mm on %s',async (_axis,...points)=>{
  const lines=source.split('\n');
  lines.splice(6,4,...points);
  const regular=await exportColoredOffAsOrcaPartsThreeMf(lines.join('\n'),'Wide layout');
  const original=await unpack(regular);
  const targeted=await unpack(await adaptOrca3mfToSnapmakerU1(regular,'0.4'));
  expect((targeted.xml.match(/<component objectid/g)??[])).toHaveLength(2);
  expect(targeted.xml).toBe(original.xml);
  expect(targeted.cfg.filament_colour).toEqual(original.cfg.filament_colour);
  expect(targeted.cfg).not.toHaveProperty('printable_area');
  expect(targeted.cfg).not.toHaveProperty('printable_height');
 });
 it('exports a single oversized object without moving or scaling it',async()=>{
  const large=exportColoredOffAsOrcaThreeMf(source.replace('-10 -5 -3','-400 -5 -3'),'Long');
  const targeted=await unpack(await adaptOrca3mfToSnapmakerU1(large,'0.2'));
  expect(targeted.xml).toBe((await unpack(large)).xml);
 });
 it('preserves separate parts',async()=>{
  const regular=await exportColoredOffAsOrcaPartsThreeMf(source,'Parts');
  const original=await unpack(regular);
  const targeted=await unpack(await adaptOrca3mfToSnapmakerU1(regular,'0.2'));
  expect((targeted.xml.match(/<component objectid/g)??[])).toHaveLength(2);
  expect(targeted.xml.match(/<triangle\b[^>]*\/>/g)).toEqual(original.xml.match(/<triangle\b[^>]*\/>/g));
 });
});
