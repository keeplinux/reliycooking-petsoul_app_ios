import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import * as T from 'three'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { MeshoptSimplifier } from 'meshoptimizer'

export async function buildWaterStationModel(output) {
  const group = new T.Group()
  group.name = 'SiliPet water fountain'
  const shell = new T.Color('#71858a')
  const recess = new T.Color('#242c2e')
  const shellMaterial = new T.MeshStandardMaterial({ vertexColors:true, roughness:.63, metalness:.09 })
  const pink = new T.MeshStandardMaterial({ color:'#edb4a3', roughness:.38, metalness:.18, side:T.DoubleSide })
  const lamp = new T.MeshStandardMaterial({ color:'#e8ae64', roughness:.38, emissive:'#ef993d', emissiveIntensity:.31, side:T.DoubleSide })
  const black = new T.MeshStandardMaterial({ color:'#202629', roughness:.42 })
  const badge = new T.MeshStandardMaterial({ color:'#eee4cd', roughness:.74 })
  const cad = new T.Group()
  const loader = new STLLoader()
  const targets = [2200,6800,1500,600]
  await MeshoptSimplifier.ready
  for (const [index, name] of ['Eared upper shell','Housing and drinking recess','Base and feet','Internal insert'].entries()) {
    const data = await readFile(new URL('../素材/stl/'+(index+1)+'.stl',import.meta.url))
    const source = loader.parse(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength))
    source.rotateY(Math.PI)
    source.deleteAttribute('normal')
    const welded = mergeVertices(source,.002)
    const position = welded.attributes.position
    const [indices] = MeshoptSimplifier.simplify(
      Uint32Array.from(welded.index.array), position.array, 3, targets[index]*3, .015, ['Permissive'],
    )
    const [remap, count] = MeshoptSimplifier.compactMesh(indices)
    const vertices = new Float32Array(count*3)
    for (let i=0;i<remap.length;i++) {
      if (remap[i]<count) vertices.set(position.array.subarray(i*3,i*3+3),remap[i]*3)
    }
    const mesh = new T.BufferGeometry()
    mesh.setIndex(new T.BufferAttribute(Uint16Array.from(indices),1))
    mesh.setAttribute('position',new T.BufferAttribute(vertices,3))
    mesh.computeVertexNormals()
    const colors = new Float32Array(vertices.length)
    for (let i=0;i<count;i++) {
      const [x,y,z] = vertices.subarray(i*3,i*3+3)
      const cavity = index===1 && Math.abs(x)<98 && y>=80 && y<246
      const tint = cavity ? recess.clone().lerp(shell,T.MathUtils.smoothstep(z,87,110)) : shell
      tint.toArray(colors,i*3)
    }
    mesh.setAttribute('color',new T.BufferAttribute(colors,3))
    const part = new T.Mesh(mesh,index===3 ? black : shellMaterial)
    part.name = name
    group.add(part)
    // Probe the full-resolution CAD surface to sit trims on the original housing.
    cad.add(new T.Mesh(welded,new T.MeshBasicMaterial({side:T.DoubleSide})))
  }

  const ray = new T.Raycaster()
  function surface(x,y) {
    ray.set(new T.Vector3(x,y,420),new T.Vector3(0,0,-1))
    return ray.intersectObject(cad)[0]?.point.z ?? 0
  }
  function strip(name, count, pair, material) {
    const positions = [], indices = []
    for(let i=0;i<count;i++) {
      positions.push(...pair(i).flat())
      const j = i*2, k = (i+1)%count*2
      indices.push(j,k,j+1,k,k+1,j+1)
    }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const mesh = new T.Mesh(geometry,material)
    mesh.name = name
    group.add(mesh)
  }

  const angles = Array.from({length:96},(_,index)=>index*Math.PI/48)
  const rimRadii = angles.map(angle=>{
    const locate = r=>surface(Math.cos(angle)*r,164+Math.sin(angle)*r)
    let radius=56
    while(radius<116 && locate(radius)<77) radius+=2
    let low=radius-2,high=radius
    for(let i=0;i<6;i++) {
      const mid=(low+high)/2
      if(locate(mid)<77) low=mid
      else high=mid
    }
    return high
  })
  strip('Blush drinking recess trim',angles.length,index=>{
    const angle=angles[index]
    const radius=(rimRadii[(index+95)%96]+2*rimRadii[index]+rimRadii[(index+1)%96])/4
    return [radius+1.5,radius+7].map(r=>{
      const x=Math.cos(angle)*r,y=164+Math.sin(angle)*r
      return [x,y,surface(x,y)+.8]
    })
  },pink)
  strip('Warm base light band',angles.length,index=>{
    const angle=angles[index],direction=new T.Vector3(Math.cos(angle),0,Math.sin(angle))
    return [33,36.2].map(y=>{
      ray.set(direction.clone().multiplyScalar(370).setY(y),direction.clone().negate())
      const hit=ray.intersectObject(cad)[0].point.addScaledVector(direction,.65)
      return hit.toArray()
    })
  },lamp)

  for(const sign of [-1,1]) {
    const outline = [[64,333],[68,340],[73,349],[77,350],[82,346],[89,337],[92,331],[78,330]]
    const positions = [sign*77,337,surface(sign*77,337)+1.25],indices=[]
    const rings=7
    for(let ring=1;ring<=rings;ring++) {
      for(const [edgeX,edgeY] of outline) {
        const x=sign*T.MathUtils.lerp(77,edgeX,ring/rings)
        const y=T.MathUtils.lerp(337,edgeY,ring/rings)
        positions.push(x,y,surface(x,y)+1.25)
      }
      for(let i=0;i<outline.length;i++) {
        const next=(i+1)%outline.length
        const a=1+(ring-1)*outline.length+i,b=1+(ring-1)*outline.length+next
        if(ring===1) indices.push(0,a,b)
        else indices.push(a-outline.length,a,b,b,b-outline.length,a-outline.length)
      }
    }
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const mesh=new T.Mesh(geometry,pink)
    mesh.name='Blush ear insert'
    group.add(mesh)
  }

  const tray = new T.Mesh(new T.CylinderGeometry(1,1,5,48),black)
  tray.scale.set(80,1,53)
  tray.position.set(0,87,37)
  tray.name='Drinking tray'
  group.add(tray)
  const trayFinish = new T.MeshStandardMaterial({color:'#3d494d',roughness:.44,metalness:.21})
  const grooves = [1,.72,.42].map(size=>{
    const rib=new T.TorusGeometry(1,.015,6,36).rotateX(-Math.PI/2).scale(73*size,16,46*size)
    return rib.translate(0,89.6,37)
  })
  const drain=new T.Mesh(mergeGeometries(grooves),trayFinish)
  drain.name='Tray drainage rings'
  group.add(drain)

  const readout=new T.Mesh(mergeGeometries([-48,-29,31,50].map(x=>
    new T.BoxGeometry(11,2.8,1.5).translate(x,298,surface(x,298)+1)
  )),badge)
  readout.name='Standby display'
  group.add(readout)

  const paw = [[0,54,6,4],[-8,60,2.4,3],[8,60,2.4,3],[-3,64,2.4,3],[3,64,2.4,3]]
  const mark=new T.Mesh(mergeGeometries(paw.map(([x,y,w,h])=>
    new T.CircleGeometry(1,16).scale(w,h,1).translate(x,y,surface(x,y)+.8)
  )),badge)
  mark.name='Paw badge'
  group.add(mark)

  group.scale.setScalar(.47/(362.5781555175781-4))
  group.position.y=-4*group.scale.y
  const asset=new T.Group()
  asset.add(group)
  const binary=Buffer.from(await new GLTFExporter().parseAsync(asset,{binary:true}))
  const sha256=createHash('sha256').update(binary).digest('hex')
  const id='silipet_water_station'
  const url=id+'-'+sha256.slice(0,10)+'.glb'
  await writeFile(output+url,binary)
  const triangles=group.children.reduce((sum,mesh)=>sum+mesh.geometry.index.count/3,0)
  return {id,role:'device',placement:null,url,sha256,bytes:binary.length,triangles,meshes:group.children.length}
}
