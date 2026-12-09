// Map plate 16/17/18 to one continuous channel in the approved whitebox.
import * as T from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const BASE = '素材/星球/技术规划/阶段2交付/export/'
const WIDTH_SCALE = 4
const WATER_COLUMNS = 12
const smooth = T.MathUtils.smoothstep
const point = () => new T.Vector3()
const material = name => new T.MeshStandardMaterial({name,vertexColors:true,roughness:name.includes('flow')?.36:.91})
const bankMaterial = material('riverbank_plush')

function centerline(tube, radiusAt, widths) {
  const vertices = tube.geometry.attributes.position
  if (vertices.count !== 201*9) throw Error('Unexpected whitebox creek topology')
  const centers = []
  for (let i=0; i<=200; i++) {
    const sum = point()
    for (let j=0; j<8; j++) sum.add(point().fromBufferAttribute(vertices,i*9+j))
    centers.push(sum.normalize())
  }

  const end = centers.at(-1)
  const forward = end.clone().sub(centers.at(-3))
  forward.addScaledVector(end,-forward.dot(end)).normalize()
  const side = point().crossVectors(end,forward).normalize()
  // Find the first ocean in a downstream fan. Penalize sharp turns.
  const outerRadius = Math.max(...widths.slice(200)) * WIDTH_SCALE + .085
  let best
  for (let angle=-65; angle<=65; angle+=5) {
    const a=T.MathUtils.degToRad(angle)
    const tangent=forward.clone().multiplyScalar(Math.cos(a)).addScaledVector(side,Math.sin(a))
    for(let arc=.015;arc<.8;arc+=.008) {
      const n=end.clone().multiplyScalar(Math.cos(arc)).addScaledVector(tangent,Math.sin(arc))
      if(radiusAt(n)>3.002) continue
      const bendRadius = 3*Math.tan(arc+.075)/(2*Math.abs(Math.sin(a)))
      if (bendRadius < outerRadius*1.35) break
      const cost=arc*(1+.45*Math.abs(a))
      if(!best || cost<best.cost) best={arc,tangent,cost}
      break
    }
  }
  if(!best) throw Error('Downstream sea boundary missing')
  const mouthStart=centers.length-1
  const length=best.arc+.075
  const steps=widths.length-centers.length
  // A single arc leaves the survey on its downstream tangent and reaches the same outlet.
  // Spreading the turn over the whole estuary keeps the widened inner bank from folding.
  const turn=2*Math.atan2(best.tangent.dot(side),best.tangent.dot(forward))
  const chord=Math.tan(length)
  for(let i=1;i<=steps;i++){
    const t=i/steps
    const fraction=Math.abs(turn)<1e-8 ? t : Math.sin(t*turn/2)/Math.sin(turn/2)
    const offset=chord*fraction
    centers.push(end.clone().addScaledVector(forward,offset*Math.cos(t*turn/2))
      .addScaledVector(side,offset*Math.sin(t*turn/2)).normalize())
  }
  return {centers,mouthStart}
}

function strip(rows, columns, sample) {
  const positions=[], colors=[], uv=[], indices=[]
  for(let i=0;i<rows.length;i++) {
    for(let j=0;j<=columns;j++){
      const {p,color,v,alpha} = sample(rows[i],j/columns)
      positions.push(...p.toArray()); colors.push(...color.toArray())
      if(alpha!==undefined) colors.push(alpha)
      uv.push(rows[i].length,v)
      if(i>0 && j>0){
        const d=i*(columns+1)+j,c=d-1,b=d-columns-1,a=b-1
        indices.push(a,b,c,b,d,c)
      }
    }
  }
  const g=new T.BufferGeometry()
  g.setIndex(indices)
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,colors.length/(positions.length/3)))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.computeVertexNormals()
  return g
}

function addDetails(rows, locate) {
  const pieces=[]
  for (const r of rows.slice(1,-1)) {
    if(r.index%4 || r.fade>.7 || r.bridgeDistance<.17) continue
    const side = r.index%8 ? 1 : -1
    const position = locate(r,side*(r.width+.025),.019*(1-r.fade))
    const size=.011+.004*(1+Math.cos(r.index*21))
    const add = (pos,scale,tint)=>{
      const geo=new T.SphereGeometry(1,5,3)
      const orientation=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),r.n)
      geo.applyMatrix4(new T.Matrix4().compose(pos,orientation,scale))
      const c=new T.Color(tint)
      geo.setAttribute('color',new T.Float32BufferAttribute(Array.from({length:geo.attributes.position.count},()=>c.toArray()).flat(),3))
      pieces.push(geo)
    }
    if(r.index%24) add(position,new T.Vector3(size*1.3,size*.72,size),'#b1a491')
    else {
      for(let i=0;i<5;i++){
        const angle=i*Math.PI*2/5
        add(position.clone().addScaledVector(r.side,.010*Math.cos(angle)).addScaledVector(r.tangent,.010*Math.sin(angle)),
          new T.Vector3(.008,.006,.008),'#f7efd5')
      }
      add(position.clone().addScaledVector(r.n,.006),new T.Vector3(.007,.005,.007),'#dfb954')
    }
  }
  return pieces.length ? new T.Mesh(mergeGeometries(pieces),bankMaterial) : null
}

export async function buildWaterway(output,tube,bridges,radiusAt,desertAt,coastalWater) {
  // Retain the reviewed width variation at each station, even when the river path changes.
  const profile=JSON.parse(await readFile('素材/星球/技术规划/阶段2交付/config/creek-width-profile.json','utf8'))
  const {centers,mouthStart}=centerline(tube,radiusAt,profile.halfWidths)
  let length=0
  const rows=centers.map((n,index)=>{
    if(index) length+=3*n.angleTo(centers[index-1])
    const tangent=centers[Math.min(index+1,centers.length-1)].clone().sub(centers[Math.max(0,index-1)])
    tangent.addScaledVector(n,-n.dot(tangent)).normalize()
    const side=point().crossVectors(tangent,n).normalize()
    const sea=smooth(index,mouthStart,centers.length-1)
    const origin=n.clone().multiplyScalar(radiusAt(n))
    const bridgeDistance=Math.min(...bridges.map(b=>b.position.distanceTo(origin)))
    const width=WIDTH_SCALE*profile.halfWidths[index]
    return {n,tangent,side,index,length,width,sea,fade:smooth(sea,.42,1),bridgeDistance,origin}
  })
  const locate=(r,lateral,raise)=>{
    const n=r.origin.clone().addScaledVector(r.side,lateral).normalize()
    return n.multiplyScalar(radiusAt(n)+raise)
  }
  const mouthRadius=rows[mouthStart].origin.length()
  const channelWidth=(r,t)=> (2*t-1)*r.width
    * (1+smooth(r.sea,0,.66)*(t>.5?.74:.28))
  const mouthWater=(r,lateral)=>{
    const n=r.origin.clone().addScaledVector(r.side,lateral).normalize()
    const join=smooth(r.sea,0,.23)
    const level=T.MathUtils.lerp(mouthRadius+.0075,3.003,smooth(r.sea,0,.94))
    return n.multiplyScalar(T.MathUtils.lerp(radiusAt(n)+.0075,level,join))
  }
  // Include the home scene's radial recess when measuring the existing water column.
  function channelDepth(r,t) {
    const mid=1-Math.abs(2*t-1)
    const base=T.MathUtils.lerp(.0045+.002*mid,.018+.035*mid,smooth(r.sea,0,.78))
    const homeRecess=.014*mid
    const previous=base+homeRecess
    const increase=.30*previous*smooth(mid,0,1)
    return {bedOffset:base+increase,waterDepth:previous+increase}
  }
  const crossingFrames=bridges.map(bridge=>{
    const r=rows.reduce((best,row)=>row.origin.distanceToSquared(bridge.position)<best.origin.distanceToSquared(bridge.position)?row:best)
    // Local +Z is the direction of travel over the deck. Its endpoints sit inside the two banks.
    const bankWidth=.047+.012*Math.cos(r.length*5)
    const u=.72
    const lateral=r.width+(u-.055)*bankWidth
    const bankHeight=.0075*(1-u)+.015*Math.sin(Math.PI*u)
    const near=locate(r,-lateral,bankHeight-.010)
    const far=locate(r,lateral,bankHeight-.010)
    const span=far.clone().sub(near)
    const z=span.clone().normalize()
    const y=point().crossVectors(z,r.tangent).normalize()
    const x=point().crossVectors(y,z).normalize()
    const matrix=new T.Matrix4().makeBasis(x,y,z).scale(new T.Vector3(1,1,span.length()/.176))
    matrix.setPosition(near.clone().lerp(far,.5))
    return {matrix,station:r.index,focus:r.origin.toArray(),angleDegrees:T.MathUtils.radToDeg(z.angleTo(r.tangent)),
      channelWidth:2*r.width,span:span.length(),landingInset:lateral-r.width}
  })
  const models=[], joins=[]
  let previousEdge, seamMaxPositionErrorPU=0, seamMaxUVError=0
  async function save(id,group,start,end,role) {
    const frame=rows[Math.floor((start+end)/2)]
    const basis=new T.Matrix4().makeBasis(frame.side,frame.n,frame.tangent.clone().negate())
    // side = tangent x up, hence side x up = -tangent.
    const q=new T.Quaternion().setFromRotationMatrix(basis)
    const inverse=new T.Matrix4().compose(frame.origin,q,new T.Vector3(1,1,1)).invert()
    let triangles=0
    for(const mesh of group.children){
      mesh.geometry.applyMatrix4(inverse)
      triangles+=mesh.geometry.index.count/3
      if (mesh.name==='creek' || mesh.name==='estuary') {
        const pos=mesh.geometry.attributes.position, uv=mesh.geometry.attributes.uv
        const edge = i => Array.from({length:WATER_COLUMNS+1},(_,j)=>({
          p: point().fromBufferAttribute(pos,i+j).applyQuaternion(q).add(frame.origin),
          uv:new T.Vector2().fromBufferAttribute(uv,i+j)
        }))
        if(previousEdge) edge(0).forEach((v,j)=>{
          seamMaxPositionErrorPU=Math.max(seamMaxPositionErrorPU,v.p.distanceTo(previousEdge[j].p))
          seamMaxUVError=Math.max(seamMaxUVError,v.uv.distanceTo(previousEdge[j].uv))
        })
        previousEdge=edge(pos.count-WATER_COLUMNS-1)
      }
    }
    if(triangles>2000) throw Error(id+' exceeds water module budget')
    const binary=Buffer.from(await new GLTFExporter().parseAsync(group,{binary:true}))
    const sha256=createHash('sha256').update(binary).digest('hex')
    const url=id+'-'+sha256.slice(0,10)+'.glb'
    const folder=BASE+id.slice(0,-2)
    await mkdir(folder,{recursive:true})
    await writeFile(folder+'/'+id+'.glb',binary)
    await writeFile(output+url,binary)
    models.push({id,role,url,sha256,triangles,meshes:group.children.length,bytes:binary.length,
      placement:{position:frame.origin.toArray(),quaternion:q.toArray(),scale:1}})
  }
  // The three upper reaches follow the tube. The last reach continues into the sea.
  const sections=[['b',0,68],['a',68,132],['c',132,mouthStart],['mouth',mouthStart,rows.length-1]]
  for(const [variant,start,end] of sections) {
    const reach=rows.slice(start,end+1)
    const mouth=variant==='mouth'
    const wet=new T.Group(), banks=new T.Group()
    const waterMat=material(mouth?'estuary_flow':'creek_flow')
    waterMat.transparent=mouth
    const surface=strip(reach,WATER_COLUMNS,(r,t)=>{
      const edge=Math.abs(t*2-1)
      const p=mouth ? mouthWater(r,channelWidth(r,t)) : locate(r,(2*t-1)*r.width,.0075)
      const color=new T.Color('#268eab').lerp(new T.Color('#69c9c4'),edge**1.6)
      if (mouth) color.lerp(coastalWater(p.clone().normalize(), false),smooth(r.sea,.20,.92))
      return {p,color,v:t,alpha:mouth ? 1-smooth(r.sea,.56,1):undefined}
    })
    const depths=reach.flatMap(r=>Array.from({length:WATER_COLUMNS+1},(_,j)=>channelDepth(r,j/WATER_COLUMNS).waterDepth))
    surface.setAttribute('_waterdepth',new T.Float32BufferAttribute(depths,1))
    // The same radial normal and longitudinal UV drive the wave on both sides of each join.
    const normals=surface.attributes.normal, vertices=surface.attributes.position
    for(let i=0;i<vertices.count;i++){
      const n=point().fromBufferAttribute(vertices,i).normalize()
      normals.setXYZ(i,n.x,n.y,n.z)
    }
    const water=new T.Mesh(surface,waterMat);water.name=mouth?'estuary':'creek';wet.add(water)
    const bedGeometry=strip(reach,mouth?8:2,(r,t)=>{
      const lateral=channelWidth(r,t)
      const p=mouth ? mouthWater(r,lateral) : locate(r,lateral,.0075)
      p.setLength(p.length()-channelDepth(r,t).bedOffset)
      return {p,color:new T.Color('#c9a36e'),v:t,alpha:mouth?Math.max(1-smooth(r.sea,.60,.94),smooth(radiusAt(p.clone().normalize()),3.001,3.016)):undefined}
    })
    const floor=new T.Mesh(bedGeometry,mouth?bankMaterial.clone():bankMaterial);floor.name='sandy_bed';banks.add(floor)
    for(const sign of [-1,1]){
      const geometry=strip(reach.filter(r=>r.sea<.84),4,(r,t)=>{
        // Increase lateral offset in vertex order on both sides for outward winding.
        const u=sign===1?t:1-t
        const flat=mouth && sign===1 ? .15*smooth(r.sea,.02,.37)*(1-smooth(r.sea,.56,.84)) : 0
        const width=(.047+.012*Math.cos(r.length*5))*(1-r.fade)+flat
        const height=(.0075*(1-u)+.015*Math.sin(Math.PI*u))*(1-r.fade)
        const ground=new T.Color('#94b34e').lerp(new T.Color('#edbe68'),desertAt(r.n))
        const color=new T.Color('#d4b683').lerp(ground,smooth(u,.20,.90))
        const lateral=channelWidth(r,sign===1?1:0)+sign*(u-.055)*width
        const p=locate(r,lateral,height)
        if(mouth){
          const shelf=mouthWater(r,lateral).length()+T.MathUtils.lerp(-.004,.013,u)
          p.setLength(T.MathUtils.lerp(p.length(),shelf,smooth(r.sea,0,.42)*(1-smooth(u,.75,1))))
        }
        return {p,color,v:u}
      })
      const bank=new T.Mesh(geometry,bankMaterial);bank.name='riverbank';banks.add(bank)
    }
    const detail=addDetails(reach,locate);if(detail){detail.name='bank_flowers_and_stones';banks.add(detail)}
    if(mouth){
      wet.add(...[...banks.children]);await save('estuary_a',wet,start,end,'water')
    } else {
      await save('river_water_'+variant,wet,start,end,'water')
      await save('river_bed_'+variant,banks,start,end,'bank')
    }
    joins.push({section:variant,from:rows[start].origin.toArray(),to:rows[end].origin.toArray(),uv:[rows[start].length,rows[end].length]})
  }
  const inside = (n,margin,includeBank) => {
    const p=n.clone().multiplyScalar(radiusAt(n))
    return rows.some(r=>{
      const width=r.width+(includeBank ? .047*(1-r.fade) : 0)+margin
      return p.distanceToSquared(r.origin)<width*width
    })
  }
  const contains = (n,margin) => inside(n,margin,true)
  const wetChannel = (n,margin) => inside(n,margin,false)
  const outlet=rows.slice(mouthStart)
  const mouthBedHeight = (n, originalRadius) => {
    const row=outlet.reduce((best,r)=>r.n.dot(n)>best.n.dot(n)?r:best)
    const offset=3*n.dot(row.side)
    const width=Math.abs(channelWidth(row,offset>0?1:0))
    const blend=smooth(row.sea,0,.16)*(1-smooth(Math.abs(offset),width*.88,width*1.15))
      *(1-smooth(3*row.n.angleTo(n),width,width+.11))
    return T.MathUtils.lerp(originalRadius,Math.min(originalRadius,mouthWater(row,offset).length()-.105),blend)
  }
  if(seamMaxPositionErrorPU>1e-5 || seamMaxUVError>1e-6) throw Error('River module seam mismatch')
  const river={seamMaxPositionErrorPU,seamMaxUVError,sharedFlowUV:true,waveAmplitudePU:.006*.29,maxWaveExcursionPU:.009*.29}
  return {models,contains,wetChannel,mouthBedHeight,river,crossingFrames,waterway:{widthScale:WIDTH_SCALE,reference:profile.source,joins,focus:{north:crossingFrames[0].focus,south:crossingFrames[1].focus,mouth:rows.find(r=>r.sea>.47).origin.toArray()}}}
}
