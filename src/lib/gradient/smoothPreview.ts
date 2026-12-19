import {BufferGeometry,Float32BufferAttribute,Group,Mesh,MeshStandardMaterial,Vector3,Vector4} from "three";
import type {ParsedOff} from "../../utils/offParser";
import type {SmoothField} from "./smoothField";
export function buildSmoothPreview(mesh:ParsedOff,field:SmoothField):Group {
 const positions=new Float32Array(mesh.faces.length*9);
 let i=0;
 for(const f of mesh.faces)for(const v of f.vertices){positions.set(mesh.vertices[v],i);i+=3;}
 const geometry=new BufferGeometry();
 geometry.setAttribute("position",new Float32BufferAttribute(positions,3));geometry.computeVertexNormals();
 const material=new MeshStandardMaterial({color:0xffffff,metalness:0.05,roughness:0.7,envMapIntensity:0.15});
 material.onBeforeCompile=shader=>{
  const stops=Array.from({length:30},(_,i)=>{
   const s=field.stops[Math.min(i,field.stops.length-1)];return new Vector4(s.color[0],s.color[1],s.color[2],s.position);
  });
  Object.assign(shader.uniforms,{gradientStops:{value:stops},gradientCount:{value:field.stops.length},gradientAxis:{value:new Vector3(...field.axis)},gradientCenter:{value:new Vector3(...field.center)},gradientA:{value:new Vector3(...field.a)},gradientB:{value:new Vector3(...field.b)},gradientRange:{value:[field.lo,field.span]},gradientKind:{value:field.kind==="linear"?0:field.kind==="radial"?(field.radialMetric==="cylindrical"?3:1):2},gradientReverse:{value:field.reverse}});
  shader.vertexShader="varying vec3 vGradientPosition;\n"+shader.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nvGradientPosition = position;");
  shader.fragmentShader='varying vec3 vGradientPosition;\nuniform vec4 gradientStops[30];\nuniform int gradientCount;\nuniform vec3 gradientAxis,gradientCenter,gradientA,gradientB;\nuniform vec2 gradientRange;\nuniform int gradientKind;\nuniform bool gradientReverse;\n'+shader.fragmentShader.replace("#include <color_fragment>",'\
#include <color_fragment>\n\
vec3 p = vGradientPosition - gradientCenter;\n\
float t = gradientKind == 0 ? dot(vGradientPosition,gradientAxis) : length(p);\n\
if (gradientKind == 3) { t = length(p-gradientAxis*dot(p,gradientAxis)); }\n\
if (gradientKind == 2) { t = fract(atan(dot(p,gradientB),dot(p,gradientA))/6.28318530718+1.0); }\n\
t = clamp((t-gradientRange.x)/gradientRange.y,0.0,1.0);\n\
if (gradientReverse) t=1.0-t;\n\
vec3 rgb=gradientStops[0].rgb;\n\
for(int j=1;j<30;j++){ if(j>=gradientCount)break; vec4 a=gradientStops[j-1]; vec4 b=gradientStops[j]; rgb=mix(a.rgb,b.rgb,clamp((t-a.w)/max(b.w-a.w,0.0000001),0.0,1.0)); if(t<=b.w)break; }\n\
diffuseColor.rgb *= mix(rgb/12.92,pow((rgb+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),rgb));');
 };
 material.customProgramCacheKey=()=>"brepia-smooth-gradient-v1";
 const group=new Group();group.add(new Mesh(geometry,material));return group;
}
