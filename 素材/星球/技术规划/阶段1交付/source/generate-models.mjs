import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

const root=process.cwd(),output=resolve(root,'public/planet-preview');mkdirSync(output,{recursive:true});
const reportDir=resolve(root,'素材/星球/技术规划/阶段1交付/reports');mkdirSync(reportDir,{recursive:true});
// GLTFExporter uses the browser FileReader API for binary containers only.
globalThis.FileReader=class {
  readAsArrayBuffer(blob){blob.arrayBuffer().then(result=>{this.result=result;this.onloadend?.();}).catch(error=>this.onerror?.(error));}
  readAsDataURL(blob){blob.arrayBuffer().then(result=>{this.result='data:'+blob.type+';base64,'+Buffer.from(result).toString('base64');this.onloadend?.();}).catch(error=>this.onerror?.(error));}
};
let seed=20261125;
const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const hash=data=>createHash('sha256').update(data).digest('hex');
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const radius=3;
const blob=readFileSync(resolve(root,'output/planets/cat-planet-whitebox.glb'));
const jsonSize=blob.readUInt32LE(12),gltf=JSON.parse(blob.subarray(20,20+jsonSize).toString());
let offset=20+jsonSize;let binary;
while(offset<blob.length){const size=blob.readUInt32LE(offset),kind=blob.readUInt32LE(offset+4);if(kind===0x004e4942)binary=blob.subarray(offset+8,offset+8+size);offset+=8+size;}
function attribute(id){const a=gltf.accessors[id],v=gltf.bufferViews[a.bufferView];const count=a.type==='VEC3'?3:a.type==='VEC2'?2:1;const bytes=a.componentType===5123?2:4;const data=binary.subarray((v.byteOffset??0)+(a.byteOffset??0),(v.byteOffset??0)+(a.byteOffset??0)+a.count*count*bytes);return new Float32Array(data.buffer.slice(data.byteOffset,data.byteOffset+data.length));}
const basePositions=attribute(gltf.meshes[0].primitives[0].attributes.POSITION);
const originalWidth=512,originalHeight=320;
if(basePositions.length/3!==(originalWidth+1)*(originalHeight+1))throw Error('Unexpected reference sphere lattice');
const heights=new Float32Array((originalWidth+1)*(originalHeight+1));
for(let i=0;i<heights.length;i++)heights[i]=Math.hypot(...basePositions.subarray(i*3,i*3+3));
function sampleRadius(normal){
 let u=Math.atan2(normal.z,-normal.x)/(2*Math.PI);if(u<0)u+=1;
 const v=Math.asin(T.MathUtils.clamp(normal.y,-1,1))/Math.PI+.5;
 const fx=u*originalWidth,fy=(1-v)*originalHeight,x=Math.floor(fx),y=Math.min(originalHeight-1,Math.floor(fy));
 const tx=fx-x,ty=fy-y,at=(a,b)=>heights[b*(originalWidth+1)+(a%(originalWidth+1))];
 return T.MathUtils.lerp(T.MathUtils.lerp(at(x,y),at(x+1,y),tx),T.MathUtils.lerp(at(x,y+1),at(x+1,y+1),tx),ty);
}
const lat=T.MathUtils.degToRad(30),lon=T.MathUtils.degToRad(-32);
const regionNormal=V(Math.cos(lat)*Math.sin(lon),Math.sin(lat),Math.cos(lat)*Math.cos(lon));
const east=V(Math.cos(lon),0,-Math.sin(lon));const south=east.clone().cross(regionNormal).normalize();
const regionQ=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(east,regionNormal,south));
const regionOrigin=regionNormal.clone().multiplyScalar(sampleRadius(regionNormal));
const regionInverse=regionQ.clone().invert();
function direction(x,z){return regionNormal.clone().addScaledVector(east,x/radius).addScaledVector(south,z/radius).normalize();}
function ground(x,z,raise=0){const n=direction(x,z);return n.multiplyScalar(sampleRadius(n)+raise);}
function localPoint(world){return world.clone().sub(regionOrigin).applyQuaternion(regionInverse);}
function placement(x,z,raise=0,yaw=0,scale=1){const n=direction(x,z);const e=east.clone().addScaledVector(n,-east.dot(n)).normalize();const s=e.clone().cross(n).normalize();const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(e,n,s)).multiply(new T.Quaternion().setFromAxisAngle(V(0,1,0),yaw));return {position:ground(x,z,raise).toArray(),quaternion:q.toArray(),scale};}
const materials={};
function material(id){return materials[id]??=(new T.MeshStandardMaterial({name:id,color:0xffffff,roughness:.9,metalness:0,vertexColors:true}));}
function paint(geometry,color){
 let g=geometry.index?geometry.toNonIndexed():geometry.clone();
 const c=new T.Color(color),colors=new Float32Array(g.attributes.position.count*3);
 const p=g.attributes.position;
 for(let i=0;i<colors.length;i+=3){const j=i/3,f=.985+.015*Math.sin(p.getX(j)*19+p.getY(j)*13+p.getZ(j)*17);colors[i]=c.r*f;colors[i+1]=c.g*f;colors[i+2]=c.b*f;}
 g.setAttribute('color',new T.BufferAttribute(colors,3));
 if(!g.getAttribute('uv'))g.setAttribute('uv',new T.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));
 return g;
}
function ellipsoid(color,position,scale,detail=2){
 const g=new T.IcosahedronGeometry(1,detail),p=g.getAttribute('position');
 for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i);const f=1+.014*Math.sin(x*31+y*19)*Math.cos(z*23-x*11);p.setXYZ(i,x*f,y*f,z*f);}
 g.scale(...scale);g.translate(...position);return paint(g,color);
}
function tube(color,points,width=.018){const curve=new T.CatmullRomCurve3(points.map(p=>V(...p)));return paint(new T.TubeGeometry(curve,16,width,8,false),color);}
function merged(name,geometries,mat){const g=mergeGeometries(geometries,false);geometries.forEach(x=>x.dispose());if(!g)throw Error('Merge failure '+name);const m=new T.Mesh(g,material(mat));m.name=name;m.castShadow=true;m.receiveShadow=true;return m;}

// Low-resolution context keeps the confirmed reference surface, with proxy biome color.
const globeGeometry=new T.SphereGeometry(radius,96,64),gp=globeGeometry.attributes.position,gcolors=[];
for(let i=0;i<gp.count;i++){
 const n=V().fromBufferAttribute(gp,i).normalize(),r=sampleRadius(n);gp.setXYZ(i,n.x*r,n.y*r,n.z*r);
 const land=T.MathUtils.smoothstep(r-radius,.002,.016),c=new T.Color('#1685bb').lerp(new T.Color('#9ab956'),land);
 if(Math.abs(n.y)>.89+.018*Math.sin(Math.atan2(n.x,n.z)*7))c.lerp(new T.Color('#eef0df'),.9);
 gcolors.push(c.r,c.g,c.b);
}
globeGeometry.setAttribute('color',new T.Float32BufferAttribute(gcolors,3));globeGeometry.computeVertexNormals();
const globe=new T.Mesh(globeGeometry,material('proxy_globe'));globe.name='whitebox_surface_proxy';

const patchPositions=[],patchUvs=[],patchIndices=[],patchColors=[],patchN=48;
for(let y=0;y<=patchN;y++)for(let x=0;x<=patchN;x++){
 const xx=(x/patchN-.5)*1.9,zz=(y/patchN-.5)*2.18;
 const p=localPoint(ground(xx,zz,.006));patchPositions.push(...p.toArray());patchUvs.push(x/patchN*3,y/patchN*3);
 const edge=Math.min(x,y,patchN-x,patchN-y)/patchN,c=new T.Color('#aec76c').lerp(new T.Color('#80a547'),Math.min(1,edge*7));
 patchColors.push(c.r,c.g,c.b);
 if(x<patchN&&y<patchN){const a=y*(patchN+1)+x,b=a+1,c=a+patchN+1,d=c+1;patchIndices.push(a,c,b,b,c,d);}
}
function surfaceGeometry(p,uv,indices,colors){const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));if(colors)g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setIndex(indices);g.computeVertexNormals();return g;}
const patch=new T.Mesh(surfaceGeometry(patchPositions,patchUvs,patchIndices,patchColors),material('ground_plush'));patch.name='grassland_a';

const trunkParts=[paint(new T.CylinderGeometry(.028,.041,.23,10,3), '#9f7049').translate(0,.115,0)];
for(let j=0;j<4;j++){const a=j*Math.PI/2;trunkParts.push(tube('#a77a50',[[0,.13,0],[Math.cos(a)*.045,.24,Math.sin(a)*.045],[Math.cos(a)*.09,.29,Math.sin(a)*.09]],.014));}
const tree=new T.Group();tree.name='broadleaf_a';tree.add(merged('trunk',trunkParts,'bark_plush'));
const crown=[],fuzz=[];const crownColors=['#709d35','#88ae40','#a0bf50','#6a913b'];
for(let j=0;j<8;j++){
 const a=j*2.399963,r=j===0?0:.09+random()*.04,y=.31+(j<4?.10:.025)+random()*.035;
 const center=V(Math.cos(a)*r,y,Math.sin(a)*r),scale=V(.10+random()*.026,.09+random()*.023,.10+random()*.018);
 crown.push(ellipsoid(crownColors[j%4],center.toArray(),scale.toArray(),4));
 for(let k=0;k<13;k++){
  const yy=random()*2-1,phi=random()*Math.PI*2,rr=Math.sqrt(1-yy*yy);
  const n=V(rr*Math.cos(phi),yy,rr*Math.sin(phi)),point=center.clone().add(n.clone().multiply(scale));
  const g=new T.IcosahedronGeometry(1,0);g.scale(.0025,.005+random()*.003,.0025);
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(V(0,1,0),n));g.translate(...point.toArray());
  fuzz.push(paint(g,crownColors[j%4]));
 }
}
tree.add(merged('crown',crown,'foliage_plush'));
tree.add(merged('crown_fuzz',fuzz,'foliage_fuzz'));

const grassParts=[];
for(let blade=0;blade<4;blade++){
 const angle=blade*2.39996,positions=[],uv=[],indices=[];const length=.045+blade*.009;
 for(let s=0;s<=5;s++)for(let side=0;side<2;side++){
  const t=s/5,w=Math.sin(Math.PI*(t*.94+.03))*.009*(side===0?-1:1);
  positions.push(Math.cos(angle)*t*t*.022+Math.sin(angle)*w,t*length,Math.sin(angle)*t*t*.022-Math.cos(angle)*w);uv.push(side,t);
  if(s<5&&side===0){const a=s*2;indices.push(a,a+1,a+2,a+1,a+3,a+2);}
 }
 const g=surfaceGeometry(positions,uv,indices);grassParts.push(paint(g,['#94ae4f','#a9bc61','#7f9f43','#bdd075'][blade]));
}
const grass=merged('grass_clump_a',grassParts,'grass_plush');

// One articulated quadruped cat. Parts are editable in source; formal skeleton is stage2.
const cat=new T.Group();cat.name='cat_a';
cat.add(merged('cat_body',[ellipsoid('#e3a061',[0,.112,-.015],[.075,.078,.12],3),ellipsoid('#f5dfba',[0,.089,.025],[.061,.055,.086],2)],'cat_coat'));
for(const [name,x,z] of [['front_left',-.047,.065],['front_right',.047,.065],['back_left',-.047,-.085],['back_right',.047,-.085]]){
 const leg=new T.Group();leg.name='leg_'+name;leg.position.set(x,.045,z);
 leg.add(merged('paw',[ellipsoid('#f2dfbc',[0,-.014,.007],[.028,.031,.038],2),ellipsoid('#d99a5e',[0,.018,0],[.024,.035,.025],2)],'cat_coat'));cat.add(leg);
}
const head=new T.Group();head.name='head_pivot';head.position.set(0,.187,.078);
head.add(merged('cat_head',[ellipsoid('#edb16d',[0,0,0],[.089,.076,.075],3),ellipsoid('#f7e6c8',[0,-.019,.053],[.068,.047,.041],2),ellipsoid('#f6e5c7',[0,.009,.052],[.018,.053,.024],2)],'cat_coat'));
const earShape=new T.Shape();earShape.moveTo(-.029,0);earShape.quadraticCurveTo(-.036,.005,-.025,.035);earShape.quadraticCurveTo(-.012,.068,0,.063);earShape.quadraticCurveTo(.016,.06,.031,.005);earShape.quadraticCurveTo(.026,-.008,-.029,0);
for(const x of [-.054,.054]){
 const ear=new T.ExtrudeGeometry(earShape,{depth:.018,bevelEnabled:true,bevelSize:.004,bevelThickness:.003,bevelSegments:2,steps:1,curveSegments:5});ear.translate(x,.041,-.006);
 head.add(merged('ear',[paint(ear,'#e8a15f'),ellipsoid('#dba49c',[x,.066,.017],[.015,.022,.005],1)],'cat_coat'));
}
const face=[];for(const x of [-.033,.033]){face.push(ellipsoid('#493b30',[x,.002,.074],[.008,.011,.005],2));face.push(ellipsoid('#fff4d9',[x-.002,.006,.079],[.0025,.003,.0015],1));}
face.push(ellipsoid('#be7f76',[0,-.021,.093],[.006,.004,.003],2));
head.add(merged('face',face,'cat_face'));cat.add(head);
const tail=new T.Group();tail.name='tail_pivot';tail.position.set(0,.12,-.10);tail.add(merged('tail',[tube('#df9e5c',[[0,0,0],[.018,.022,-.048],[.032,.078,-.07],[.02,.12,-.06]],.019),ellipsoid('#f3dbb1',[.02,.12,-.06],[.021,.023,.021],2)],'cat_coat'));cat.add(tail);

const path=new T.CatmullRomCurve3([[-.48,0,-1.03],[-.4,0,-.65],[-.1,0,-.28],[.12,0,.03],[.17,0,.45],[.42,0,1.07]].map(p=>V(...p)));
const fullLength=path.getLength(),seamRecords=[];
function strip(start,end,lo,hi,raise,kind){
 const positions=[],uv=[],indices=[],colors=[],longN=48,wideN=kind==='water'?6:3;
 for(let i=0;i<=longN;i++){
  const t=T.MathUtils.lerp(start,end,i/longN),point=path.getPoint(t),tangent=path.getTangent(t),side=V(-tangent.z,0,tangent.x).normalize();
  for(let j=0;j<=wideN;j++){
   const across=T.MathUtils.lerp(lo,hi,j/wideN),x=point.x+side.x*across,z=point.z+side.z*across;
   let bump=raise;if(kind!=='water')bump+=.012*Math.sin(j/wideN*Math.PI);
   const world=ground(x,z,bump);positions.push(...localPoint(world).toArray());uv.push(t*fullLength,(across/.095+1)/2);
   const c=new T.Color(kind==='water'?'#35b7c8':j===0||j===wideN?'#b3c67b':'#bca778');colors.push(c.r,c.g,c.b);
   if(i<longN&&j<wideN){const a=i*(wideN+1)+j,b=a+1,c=a+wideN+1,d=c+1;indices.push(a,b,c,b,d,c);}
  }
 }
 const g=surfaceGeometry(positions,uv,indices,colors);
 if(kind==='water')seamRecords.push({start,end,startVertices:positions.slice(0,(wideN+1)*3),endVertices:positions.slice(-(wideN+1)*3),startUV:uv.slice(0,(wideN+1)*2),endUV:uv.slice(-(wideN+1)*2)});
 return new T.Mesh(g,material(kind==='water'?'water_flow':'bank_plush'));
}
const segments=[];
for(let i=0;i<2;i++){
 const start=i*.5,end=(i+1)*.5;
 const water=strip(start,end,-.095,.095,.032,'water');water.name='water_segment_'+i;
 const bank=new T.Group();bank.name='bank_segment_'+i;
 for(const [lo,hi] of [[-.16,-.095],[.095,.16]]){const m=strip(start,end,lo,hi,.037,'bank');m.name='river_bank';bank.add(m);}
 segments.push({water,bank});
}
const regionPlacement={position:regionOrigin.toArray(),quaternion:regionQ.toArray(),scale:1};
const treeSites=[[-.68,-.47],[-.72,-.2],[-.47,-.38],[-.65,.03],[-.40,-.04],[.64,.48],[.71,.72],[.48,.68],[.69,.22]];
const trees=treeSites.map(([x,z],i)=>({id:'tree_'+i,...placement(x,z,.009,(random()-.5)*Math.PI,.8+random()*.3)}));
const grasses=[];
for(let i=0;i<320;i++){
 const x=(random()-.5)*1.65,z=(random()-.5)*1.9;
 let distance=Infinity;for(let t=0;t<=1;t+=.025){const p=path.getPoint(t);distance=Math.min(distance,Math.hypot(x-p.x,z-p.z));}
 if(distance<.19||Math.hypot(x+.20,z-.20)<.15)continue;
 grasses.push({id:'grass_'+i,...placement(x,z,.008,random()*Math.PI*2,.7+random()*.75)});
}
const models=[];
async function exportModel(id,object,role,transform,extra={}){
 const container=new T.Group();container.name=id;container.add(object);object.userData={...object.userData,assetId:id,role};
 const result=await new GLTFExporter().parseAsync(container,{binary:true,onlyVisible:true,trs:true});const data=Buffer.from(result),sha=hash(data),filename=id+'-'+sha.slice(0,12)+'.glb';
 writeFileSync(resolve(output,filename),data);
 let triangles=0,meshes=0;object.traverse(o=>{if(o.isMesh){meshes++;triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;}});
 const box=new T.Box3().setFromObject(object);models.push({id,role,url:filename,sha256:sha,bytes:data.length,triangles,meshes,placement:transform,bboxMin:box.min.toArray(),bboxMax:box.max.toArray(),...extra});
}
await exportModel('planet_proxy',globe,'proxy',{position:[0,0,0],quaternion:[0,0,0,1],scale:1});
await exportModel('grassland_a',patch,'ground',regionPlacement);
await exportModel('broadleaf_a',tree,'tree',null,{instances:trees});
await exportModel('grass_clump_a',grass,'grass',null,{instances:grasses});
await exportModel('cat_a',cat,'cat',placement(-.22,.20,.010,-.35,1.2));
for(let i=0;i<segments.length;i++){
 await exportModel('river_water_b_'+i,segments[i].water,'water',regionPlacement);
 await exportModel('river_bed_b_'+i,segments[i].bank,'bank',regionPlacement);
}
const seamError=Math.max(...seamRecords[0].endVertices.map((v,i)=>Math.abs(v-seamRecords[1].startVertices[i])));
const seamUvError=Math.max(...seamRecords[0].endUV.map((v,i)=>Math.abs(v-seamRecords[1].startUV[i])));
if(seamError>1e-8||seamUvError>1e-8)throw Error('River seam does not match');
const textures=['felt-color.png','felt-normal.png','felt-roughness.png'].map(url=>{const data=readFileSync(resolve(output,url));return {url,sha256:hash(data),bytes:data.length};});
const config={schemaVersion:'1.0.0',version:'s1-ios-20261125-v1',seed:20261125,activePlatform:'iOS',assetStatus:'phase1_procedural_lookdev_candidate_not_final_library',
 radiusPU:radius,region:{latitudeDeg:30,longitudeDeg:-32,normal:regionNormal.toArray(),placement:regionPlacement},
 reference:{whiteboxSha256:hash(blob),proxy:'96x64 resampling of confirmed first surface mesh; biome colors are context proxies, not phase3 geography acceptance'},
 textures,models,river:{seamMaxPositionErrorPU:seamError,seamMaxUVError:seamUvError,sharedFlowUV:true,waveAmplitudePU:.006,maxWaveExcursionPU:.009},
 light:{position:[-6,9,9],worldFixed:true,shadowMap:1024},
 limits:['程序化可编辑源与真实GLB，非Blender精修正式资产','KTX2链路暂未验证，本小样用PNG并报告实际资源','完整66款资产、整球地理细节与正式猫骨骼在后续阶段']};
writeFileSync(resolve(output,'manifest.json'),JSON.stringify(config,null,2)+'\n');
writeFileSync(resolve(reportDir,'model-build.json'),JSON.stringify({version:config.version,modelCount:models.length,modelBytes:models.reduce((n,m)=>n+m.bytes,0),textureBytes:textures.reduce((n,t)=>n+t.bytes,0),trees:trees.length,grassClumps:grasses.length,referenceSha256:config.reference.whiteboxSha256,river:config.river,models},null,2)+'\n');
// Remove only old content-hashed GLBs generated by this same preview builder.
const kept=new Set(models.map(m=>m.url));for(const name of readdirSync(output))if(/^[a-z0-9_]+-[a-f0-9]{12}\.glb$/.test(name)&&!kept.has(name))unlinkSync(resolve(output,name));
console.log(JSON.stringify({modelCount:models.length,modelBytes:models.reduce((n,m)=>n+m.bytes,0),textureBytes:textures.reduce((n,t)=>n+t.bytes,0),trees:trees.length,grassClumps:grasses.length,seamError,seamUvError}));
