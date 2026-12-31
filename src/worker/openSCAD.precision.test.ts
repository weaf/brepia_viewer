import {it,expect,vi} from 'vitest';
import OpenSCADWrapper from './openSCAD';
const project={schemaVersion:1 as const,entrypointPath:'main.scad',files:[{path:'main.scad',content:'cube(1);'}]};
it('writes the STL companion as binary (.binstl) beside the colored OFF in one render',async()=>{
 const wrapper=new OpenSCADWrapper();
 const result={output:new Uint8Array([1,2]),exitCode:0,duration:1,fileType:'stl',log:{stdErr:[],stdOut:[]}};
 const execute=vi.spyOn(wrapper,'executeOpenscad').mockResolvedValue(result);
 await expect(wrapper.preview({project,fileType:'stl',params:[]})).resolves.toBe(result);
 expect(execute).toHaveBeenLastCalledWith(project,'stl',['--backend=manifold','--enable=lazy-union','--enable=roof'],[{path:'/out.off',key:'off'}],'binstl');
 await wrapper.preview({project,fileType:'stl',params:[],includeColorData:false});
 expect(execute).toHaveBeenLastCalledWith(project,'stl',['--backend=manifold','--enable=lazy-union','--enable=roof'],[],'binstl');
 await wrapper.preview({project,fileType:'off',params:[],includeColorData:false});
 expect(execute).toHaveBeenLastCalledWith(project,'off',['--backend=manifold','--enable=lazy-union','--enable=roof'],[],undefined);
 // Fast-preview retry carries $preview=true; exports never do.
 await wrapper.preview({project,fileType:'stl',params:[],fastPreview:true});
 expect(execute).toHaveBeenLastCalledWith(project,'stl',['--backend=manifold','--enable=lazy-union','--enable=roof','-D$preview=true'],[{path:'/out.off',key:'off'}],'binstl');
 await wrapper.exportFile({project,fileType:'stl',params:[]});
 expect(execute).toHaveBeenLastCalledWith(project,'stl',['--export-format=binstl','--backend=manifold','--enable=lazy-union']);
});
