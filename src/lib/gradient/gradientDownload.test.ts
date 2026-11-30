import {zipSync,strToU8} from 'fflate';
import {describe,it,expect} from 'vitest';
import {gradientFilename,validateGradientArchive} from './gradientDownload';
describe('gradient download boundary',()=>{
 it('sanitizes model paths and empty names',()=>{
  expect(gradientFilename('../folder/a:b?.scad','gradient')).toBe('-folder-a-b-.scad-gradient.3mf');
  expect(gradientFilename(' . ','gradient')).toBe('model-gradient.3mf');
  expect(gradientFilename('a'.repeat(200),'physical-rings')).toHaveLength(119);
 });
 it('rejects absent, empty and non-ZIP worker blobs',async()=>{
  for(const blob of [undefined,{},new Blob(),new Blob(['not zip'])])await expect(validateGradientArchive(blob)).rejects.toThrow(/3MF archive/);
  await expect(validateGradientArchive(new Blob([new Uint8Array([80,75,3,4])]))).rejects.toThrow(/invalid/);
  const zip=zipSync(Object.fromEntries(['[Content_Types].xml','_rels/.rels','3D/3dmodel.model','Metadata/project_settings.config'].map(k=>[k,strToU8('test archive entry')])));
  await expect(validateGradientArchive(new Blob([zip as Uint8Array<ArrayBuffer>]))).resolves.toBeUndefined();
 });
});
