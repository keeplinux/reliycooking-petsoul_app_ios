import * as T from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { mkdir, writeFile } from 'node:fs/promises'

const BASE = '素材/星球/技术规划/阶段2交付/export/'
const { lerp, smoothstep: smooth } = T.MathUtils
const LEVEL = 3.023
const CELL = .16
const UP = new T.Vector3(0,1,0)
const color = value => new T.Color(value)
const DEEP = color('#1176ae')
const SEA = color('#299fbe')
const SHOAL = color('#56c5c5')
const WASH = color('#c7e7da')
const GRASS = color('#94b34e')
const EDGE_GRASS = color('#a2b85d')
const SAND = color('#e7bb73')
const WET_SAND = color('#cbaa78')
const ROCK = color('#9d9586')
const felt = new T.MeshStandardMaterial({name:'world_felt',vertexColors:true,roughness:.87})

export function surveyCoast(whitebox,radiusAt) {
  const bins = new Map(), outline = []
  const key = (x,y,z) => (x+32)*4096+(y+32)*64+z+32
  const cell = x => Math.floor(x/CELL)
  const source = i => new T.Vector3().fromBufferAttribute(whitebox,i)
  function edge(a,b) {
    const h1=a.length(), h2=b.length()
    if ((h1>=LEVEL)===(h2>=LEVEL)) return
    const p=a.clone().lerp(b,(LEVEL-h1)/(h2-h1)).setLength(3)
    outline.push(p)
    const k=key(cell(p.x),cell(p.y),cell(p.z))
    if (!bins.has(k)) bins.set(k,[])
    bins.get(k).push(p)
  }
  for (let v=0;v<=320;v++) for(let u=0;u<512;u++){
    const i=v*513+u, a=source(i)
    edge(a,source(i+1))
    if(v<320) edge(a,source(i+513))
  }
  const nearest = (hint,points=outline) => points.reduce((best,p)=>p.distanceToSquared(hint)<best.distanceToSquared(hint)?p:best)
  const island = new T.Vector3(2.12245,.62593,2.04952).normalize()
  const rocky = nearest(new T.Vector3(-2.47,-.18,1.67).setLength(3)).clone().normalize()
  const mainland = nearest(new T.Vector3(1.26,.52,2.68).setLength(3),outline.filter(p=>p.x<1.45 && p.z>0)).clone().normalize()
  function distance(n) {
    const p=n.clone().multiplyScalar(3)
    const x=cell(p.x),y=cell(p.y),z=cell(p.z)
    let d=CELL*CELL
    for(let dx=-1;dx<=1;dx++) for(let dy=-1;dy<=1;dy++) for(let dz=-1;dz<=1;dz++){
      const points=bins.get(key(x+dx,y+dy,z+dz))
      if(points) for(const q of points) d=Math.min(d,p.distanceToSquared(q))
    }
    return Math.sqrt(d)
  }
  function shape(n) {
    const h=radiusAt(n)
    return { height:h, distance:distance(n)*(h>=LEVEL ? 1 : -1) }
  }
  function water(n, fadeAtShore=true) {
    const d=distance(n)
    const wet=DEEP.clone().lerp(SEA,1-smooth(d,.063,.16))
      .lerp(SHOAL,1-smooth(d,.013,.093))
    if(fadeAtShore) wet.lerp(WASH,.62*(1-smooth(d,.007,.035)))
    return wet
  }
  return {shape,water,radiusAt,island,rocky,mainland,outline}
}

export function shoreTint(d, grass, sandWeight, rockWeight) {
  const turf=grass.clone().lerp(EDGE_GRASS, .35*(1-smooth(d,.018,.09)))
  const grit=WET_SAND.clone().lerp(SAND,smooth(d,.008,.075)).lerp(ROCK,rockWeight*.95)
  const strip=lerp(.038,.151,sandWeight) + rockWeight*.083
  return grit.lerp(turf,smooth(d,strip*.30,strip))
}

// Split only shore triangles. Shared midpoints keep adjacent faces connected.
export function refineCoast(globe, survey) {
  const positions = [], uvs = [], profiles = [], index = []
  const original=globe.attributes.position, uv=globe.attributes.uv
  function vertex(n,u,v) {
    const profile=survey.shape(n)
    positions.push(...n.clone().multiplyScalar(profile.height).toArray())
    uvs.push(u,v)
    profiles.push(profile)
    return profiles.length-1
  }
  for(let i=0;i<original.count;i++) vertex(new T.Vector3().fromBufferAttribute(original,i).normalize(),uv.getX(i),uv.getY(i))
  const midpoints=new Map()
  const at = i => new T.Vector3().fromArray(positions,i*3).normalize()
  function midpoint(a,b) {
    const key=Math.min(a,b)*original.count+Math.max(a,b)
    if(midpoints.has(key)) return midpoints.get(key)
    const near=Math.min(Math.abs(profiles[a].distance),Math.abs(profiles[b].distance))
    const crosses=profiles[a].distance*profiles[b].distance<0
    const mid= near<.084 || crosses ? vertex(at(a).add(at(b)).normalize(),
      (uvs[a*2]+uvs[b*2])/2,(uvs[a*2+1]+uvs[b*2+1])/2) : -1
    midpoints.set(key,mid)
    return mid
  }
  const triangles=globe.index.array
  for(let i=0;i<triangles.length;i+=3) {
    const [a,b,c]=triangles.subarray(i,i+3)
    const ab=midpoint(a,b),bc=midpoint(b,c),ca=midpoint(c,a)
    if(ab<0 && bc<0 && ca<0) {index.push(a,b,c);continue}
    const loop=[a,ab,b,bc,c,ca].filter(v=>v>=0)
    const center=vertex(at(a).add(at(b)).add(at(c)).normalize(),
      (uvs[a*2]+uvs[b*2]+uvs[c*2])/3,(uvs[a*2+1]+uvs[b*2+1]+uvs[c*2+1])/3)
    for(let j=0;j<loop.length;j++) index.push(loop[j],loop[(j+1)%loop.length],center)
  }
  const geometry=new T.BufferGeometry()
  geometry.setIndex(index)
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2))
  return {geometry,profiles}
}

function paint(geometry, tint) {
  const shade=[]
  for(let i=0;i<geometry.attributes.position.count;i++) shade.push(...tint(i).toArray())
  geometry.setAttribute('color',new T.Float32BufferAttribute(shade,3))
  return geometry
}

function stone(center,scale,orientation,tint,detail) {
  const geometry=new T.IcosahedronGeometry(1,detail)
  const position=geometry.attributes.position
  for(let i=0;i<position.count;i++){
    const p=new T.Vector3().fromBufferAttribute(position,i)
    const ridges=1+.09*Math.sin(8*p.x+3*p.z)*Math.cos(5*p.y+1.5*p.z)
    p.multiplyScalar(ridges).multiply(scale).applyQuaternion(orientation).add(center)
    position.setXYZ(i,p.x,p.y,p.z)
  }
  geometry.computeVertexNormals()
  return paint(geometry,i=>{
    const p=new T.Vector3().fromBufferAttribute(position,i)
    return tint.clone().multiplyScalar(.96+.09*Math.sin(41*p.x+23*p.z))
  })
}

export function coastalRocks(survey,inWaterway) {
  const rocks=[]
  const used=[]
  const seedPoint=survey.rocky.clone().multiplyScalar(3)
  const candidates=survey.outline.filter(p=>p.distanceTo(seedPoint)<.27)
    .sort((a,b)=>a.y-b.y)
  for(const p of candidates) {
    if(used.some(q=>q.distanceTo(p)<.072)) continue
    const sea=p.clone().normalize()
    if(inWaterway(sea,.10)) continue
    const east=new T.Vector3(sea.z,0,-sea.x).normalize()
    const north=new T.Vector3().crossVectors(sea,east)
    let inland=sea,bestRadius=survey.radiusAt(sea)
    for (const a of [0,1,2,3,4,5,6,7]) {
      const angle=a*Math.PI/4
      const n=sea.clone().addScaledVector(east,.019*Math.cos(angle)).addScaledVector(north,.019*Math.sin(angle)).normalize()
      const r=survey.radiusAt(n)
      if(r>bestRadius){inland=n;bestRadius=r}
    }
    if(bestRadius<3.031) continue
    const edge=new T.Vector3().crossVectors(sea,inland).normalize()
    const i=used.length
    const chips = [
      [.84,0,.038+.008*Math.sin(i*5)],
      [.48,.021,.021],
      [1.16,-.022,.020],
    ]
    for(const [depth,offset,size] of chips) {
      const position=sea.clone().lerp(inland,depth).addScaledVector(edge,offset/3).normalize()
      const h=survey.radiusAt(position)
      if(h<3.018) continue
      const contact=position.clone().multiplyScalar(h-.003)
      const q=new T.Quaternion().setFromUnitVectors(UP,position)
      rocks.push(stone(contact,new T.Vector3(size*1.19,size*.56,size),q,color(['#9d9180','#afa493','#8b8279'][rocks.length%3]),1))
    }
    used.push(p)
  }
  return rocks.length ? mergeGeometries(rocks) : null
}

function tileGeometry(nx,ny,point,tint) {
  const positions=[],uv=[],index=[]
  for(let y=0;y<=ny;y++) for(let x=0;x<=nx;x++){
    const p=point(x/nx,y/ny)
    positions.push(...p.toArray())
    uv.push(x/nx,y/ny)
    if(x && y){
      const d=y*(nx+1)+x,c=d-1,b=d-nx-1,a=b-1
      index.push(a,c,b,b,c,d)
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return paint(geometry,i=>tint(i%(nx+1)/nx,Math.floor(i/(nx+1))/ny))
}

function shoreSkirt(nx, ny, point) {
  const edge=[]
  for(let x=0;x<nx;x++) edge.push(point(x/nx,0))
  for(let y=0;y<ny;y++) edge.push(point(1,y/ny))
  for(let x=nx;x>0;x--) edge.push(point(x/nx,1))
  for(let y=ny;y>0;y--) edge.push(point(0,y/ny))
  const width=edge.length
  const positions=[], shades=[],uv=[], index=[]
  for(let row=0;row<3;row++){
    for(let i=0;i<width;i++){
      const p=edge[i], wet=1-smooth(p.y,-.016,.020)
      const foot= row===0 ? 1 : row===1 ? .99 : .93
      positions.push(p.x*foot,row===0 ? p.y : row===1 ? lerp(-.061,p.y,.40) : -.061,p.z*foot)
      const tint=color('#b39461').lerp(SEA,wet).multiplyScalar(row===2 ? .80 : .93)
      shades.push(...tint.toArray())
      uv.push(i/width,row*.5)
      if(row){
        const b=row*width+i,next=row*width+(i+1)%width
        index.push(b-width,next-width,b,next-width,next,b)
      }
    }
  }
  const outline=edge.map(p=>new T.Vector2(p.x*.93,p.z*.93))
  for(const [a,b,c] of T.ShapeUtils.triangulateShape(outline,[])) index.push(2*width+a,2*width+b,2*width+c)
  const geometry=new T.BufferGeometry()
  geometry.setIndex(index)
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geometry.setAttribute('color',new T.Float32BufferAttribute(shades,3))
  geometry.computeVertexNormals()
  return geometry
}

function shoreTile(kind,lod) {
  const group=new T.Group()
  const edge=x=>.048*Math.sin(x*Math.PI*2-.65)+.017*Math.cos(x*Math.PI*4+.31)
  const point=(x,y)=>{
    const d=(y-.37)*.41
    const height=lerp(-.024,.051,smooth(d,-.030,.094))
    const z=d+edge(x)
    return new T.Vector3((x-.5)*.58,height*(.91+.09*Math.sin(x*12+2)),z)
  }
  const nx=lod?22:43, ny=lod?14:27
  const geometry=tileGeometry(nx,ny,point,(x,y)=>{
    const d=(y-.37)*.41
    if(d<0) return DEEP.clone().lerp(SHOAL,1-smooth(-d,.013,.145))
      .lerp(WASH,.64*(1-smooth(-d,.004,.027)))
    const texture=.965+.039*Math.sin(x*136+y*26)*Math.cos(y*112-x*5)
    const upper=kind==='b'?SAND:kind==='c'?ROCK:GRASS
    return shoreTint(d,upper,kind==='b'?1:0,kind==='c'?1:0).multiplyScalar(texture)
  })
  const bank=new T.Mesh(geometry,felt);bank.name='Shore surface';group.add(bank)
  const skirt=new T.Mesh(shoreSkirt(nx,ny,point),felt);skirt.name='Rounded base';group.add(skirt)
  if(kind==='c'){
    const pieces=[]
    for(let i=0;i<(lod?9:15);i++){
      const x=.04+i/(lod?9:15)*.91
      const p=point(x,.53+.08*Math.sin(i*5))
      const size=(i%4===1?.037:.017)+.006*Math.sin(i*5)
      const mesh=stone(p,new T.Vector3(size*1.25,size*.75,size),new T.Quaternion(),color(i%2?'#a3988b':'#897e6f'),lod?0:1)
      const indexed=new T.BufferGeometry()
      indexed.copy(mesh).setIndex(Array.from({length:mesh.attributes.position.count},(_,j)=>j))
      pieces.push(indexed)
    }
    const rocks=new T.Mesh(mergeGeometries(pieces),felt);rocks.name='Felt shoreline rocks';group.add(rocks)
  }
  return group
}

function islandTile(survey,kind,lod) {
  const n=survey.island
  const east=new T.Vector3().crossVectors(UP,n).normalize()
  const forward=new T.Vector3().crossVectors(east,n)
  const shape = angle => {
    const axis=east.clone().multiplyScalar(Math.cos(angle)).addScaledVector(forward,Math.sin(angle))
    let left=0,right=.61
    for(let i=0;i<14;i++){
      const r=(left+right)/2
      const p=n.clone().multiplyScalar(3).addScaledVector(axis,r).normalize()
      if(survey.radiusAt(p)>LEVEL) left=r
      else right=r
    }
    return (left+right)/2
  }
  const sides=lod?44:88
  const radius=Array.from({length:sides+1},(_,i)=>shape(i/sides*Math.PI*2))
  const geometry=tileGeometry(sides,lod?18:34,(x,y)=>{
    const a=x*2*Math.PI
    const r=radius[Math.round(x*sides)]
    const phase=kind==='a'?.92:kind==='b'?1.28:.61
    const turn=a-phase
    const inset=.22*Math.pow(Math.max(0,Math.cos(turn)),10)
    const form=1-inset+.07*Math.sin(3*a+phase)+.043*Math.cos(2*a-1)
    // Start below the water, wrap over the shoulder, then finish at the soft grass dome.
    const t=y<.25 ? lerp(.0001,1.25,smooth(y,0,.25)) : lerp(1.25,.0001,smooth(y,.25,1))
    const h=y<.25 ? lerp(-.076,-.006,smooth(y,.12,.25)) : lerp(-.006,.074,smooth(y,.43,.91))
    return new T.Vector3(Math.cos(a)*t*r*form,h,Math.sin(a)*t*r*form)
  },(x,y)=>{
    const d=y-.44
    return d<0 ? DEEP.clone().lerp(SHOAL,smooth(y,.12,.42)).lerp(WASH,.52*smooth(y,.32,.44))
      : shoreTint(d*.56,GRASS,.10,0).multiplyScalar(.98+.038*Math.cos(33*x+6*y)*Math.sin(24*y))
  })
  return new T.Mesh(geometry,felt)
}

export const coastAssets = ['shore_a','shore_b','shore_c','island_a','island_b','island_c']

export async function exportCoastAssets(survey) {
  for (const name of coastAssets) {
    const [family,kind]=name.split('_')
    const folder=BASE+family
    await mkdir(folder,{recursive:true})
    for(const lod of [0,1]){
      const model=family==='shore'?shoreTile(kind,lod):islandTile(survey,kind,lod)
      model.name=name
      const data=Buffer.from(await new GLTFExporter().parseAsync(model,{binary:true}))
      await writeFile(folder+'/'+name+(lod?'_lod1':'')+'.glb',data)
    }
  }
}
