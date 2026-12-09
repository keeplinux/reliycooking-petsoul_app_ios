import * as T from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { mkdir, writeFile } from 'node:fs/promises'

const BASE = '素材/星球/技术规划/阶段2交付/export/ocean_shell'
const { smoothstep: smooth } = T.MathUtils
const BASE_WATER = new T.Color('#1478b3')
const SHALLOWS = new T.Color('#42b0c5')
const CREST = new T.Color('#8ed1d4')
const INNER = new T.Color('#154968')

export function bindOceanData(geometry, profiles, mouth) {
  const start=new T.Vector3().fromArray(mouth.from).setLength(3)
  const end=new T.Vector3().fromArray(mouth.to).setLength(3)
  const axis=end.clone().sub(start)
  const span=axis.lengthSq()
  const positions=geometry.attributes.position
  const data=new Float32Array(positions.count*3)
  const p=new T.Vector3(), fromStart=new T.Vector3(), nearest=new T.Vector3()
  for(let i=0;i<positions.count;i++){
    const {height,distance}=profiles[i]
    const mask=1-smooth(height,3.005,3.019)
    p.fromBufferAttribute(positions,i).setLength(3)
    fromStart.copy(p).sub(start)
    const t=T.MathUtils.clamp(fromStart.dot(axis)/span,0,1)
    nearest.copy(start).addScaledVector(axis,t)
    const outlet=.38+.62*smooth(p.distanceTo(nearest),.46,.84)
    data.set([Math.abs(distance),mask,outlet],i*3)
  }
  geometry.setAttribute('_oceandata',new T.BufferAttribute(data,3))
}

function shellSurface(longitude,latitude,radius,inward=false) {
  const geometry=new T.SphereGeometry(radius,longitude,latitude)
  const position=geometry.attributes.position
  const colors=[], data=[]
  const n=new T.Vector3()
  for(let i=0;i<position.count;i++){
    n.fromBufferAttribute(position,i).normalize()
    const relief=Math.sin(n.x*30+n.y*16+n.z*27+1.46*Math.sin(n.y*21))
    const crest=smooth(relief,.82,1)*(.55+.45*Math.sin(n.x*63-n.y*31))
    const tint=inward ? INNER : BASE_WATER.clone().lerp(SHALLOWS,.43+.25*Math.sin(n.y*3.7+n.z*.9))
      .lerp(CREST,.39*crest)
    colors.push(...tint.toArray())
    data.push(.16,inward ? 0 : 1,1)
    if(inward)geometry.attributes.normal.setXYZ(i,-n.x,-n.y,-n.z)
  }
  if(inward){
    const index=geometry.index.array
    for(let i=0;i<index.length;i+=3)[index[i+1],index[i+2]]=[index[i+2],index[i+1]]
  }
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setAttribute('_oceandata',new T.Float32BufferAttribute(data,3))
  const water=new T.Mesh(geometry,new T.MeshStandardMaterial({
    name:inward?'ocean_inner':'planet_surface',vertexColors:true,roughness:inward?.87:.44,
  }))
  water.name=inward?'Inner shell':'Ocean surface'
  return water
}

export async function exportOceanShell() {
  await mkdir(BASE,{recursive:true})
  for(const [lod,longitude,latitude] of [[0,64,36],[1,36,22]]){
    const group=new T.Group()
    group.name='ocean_shell_a'
    group.add(shellSurface(longitude,latitude,3),shellSurface(longitude,latitude,2.968,true))
    const data=await new GLTFExporter().parseAsync(group,{binary:true})
    await writeFile(BASE+'/ocean_shell_a'+(lod?'_lod1':'')+'.glb',Buffer.from(data))
  }
}
