// Run from the repository root. Child slots below belong to the audited whitebox revision.
import * as T from 'three'
import { desertWeight as desert, buildDesertEdge } from './planet-desert-edge.mjs'
import { buildLandscapeDetails } from './planet-landscape-details.mjs'
import { buildCatRoutine } from './planet-cat-routine.mjs'
import { buildRoamingCats } from './planet-roaming-cats.mjs'
import { buildCatWalk, routeOnLand, sampledWalk } from './planet-cat-walk.mjs'
import { buildCatActivities } from './planet-cat-activities.mjs'
import { buildCatFacilities } from './planet-cat-facilities.mjs'
import { buildPolar } from './planet-polar.mjs'
import { buildVolcano } from './planet-volcano.mjs'
import { surveyCoast, refineCoast, shoreTint, coastalRocks, exportCoastAssets } from './planet-coast.mjs'
import { bindOceanData, exportOceanShell } from './planet-ocean.mjs'
import { buildWaterway } from './build-waterway.mjs'
import { buildWaterStationModel } from './build-water-station-model.mjs'
import { publishDetailedTree } from './planet-trees.mjs'
import { buildBridge } from './planet-bridges.mjs'
import { buildCloudModels } from './planet-clouds.mjs'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'

const path = 'public/planet-preview/'
const manifest = JSON.parse(await readFile(path+'manifest.json','utf8'))
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const bytes = await readFile('output/planets/cat-planet-whitebox.glb')
if (hash(bytes) !== '9729a78407c972e68663f6ddba5e6939461e5c749e6409c8180aa2ce142b4cbc') throw Error('Review whitebox node mapping before rebuilding')
const { scene: reference } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')
reference.updateMatrixWorld(true)
const [root] = reference.children
const parts = root.children[0].children
const source = parts[0].geometry.attributes.position
const radiusAt = (i, j) => new T.Vector3().fromBufferAttribute(source, j * 513 + i).length()
function radius(n) {
  const u = ((Math.atan2(n.z, -n.x) / (2 * Math.PI) + 1) % 1) * 512
  const v = Math.acos(T.MathUtils.clamp(n.y, -1, 1)) * 320 / Math.PI
  const i = Math.floor(u), j = Math.min(319, Math.floor(v))
  const row = y => T.MathUtils.lerp(radiusAt(i, y), radiusAt(i + 1, y), u - i)
  return T.MathUtils.lerp(row(j), row(j + 1), v - j)
}
let seed = 1130
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
const smooth = T.MathUtils.smoothstep
const coastline = surveyCoast(source, radius)
const { geometry:globe, profiles } = refineCoast(new T.SphereGeometry(1,224,144),coastline)
const surface = globe.attributes.position, shades = []
const meadowColor = new T.Color('#94b34e')
const sandColor = new T.Color('#edbe68')
const dryGrass = new T.Color('#b0b55d')
const straw = new T.Color('#ccba74')
const volcanicSoil = new T.Color('#8c7560')
const estuaryDirection = new T.Vector3(.075,-.753,.654).normalize()
function terrainTint(n,{height,distance}) {
  const dry = desert(n)
  const land = meadowColor.clone().lerp(dryGrass,smooth(dry,0,.38))
    .lerp(straw,smooth(dry,.24,.69)).lerp(sandColor,smooth(dry,.56,.94))
  if (n.z<-.94) {
    const distance=3*Math.hypot(n.x,n.y)+.018*Math.sin(26*n.x+8*n.y)
    land.lerp(volcanicSoil,1-smooth(distance,.45,.70))
  }
  land.multiplyScalar(1+dry*.033*Math.sin(70*n.y+7*Math.sin(n.x*12)))
  const islandSand=n.x>.53 && n.dot(coastline.island)>.973 ? .83 : 0
  const sandWeight=Math.max(dry,islandSand,.86*smooth(n.dot(estuaryDirection),.951,.995))
  const rockWeight=smooth(n.dot(coastline.rocky),.972,.999)
  const c = height<3.019 ? coastline.water(n) :
    coastline.water(n).lerp(shoreTint(Math.max(0,distance),land,sandWeight,rockWeight),smooth(height,3.019,3.029))
  c.multiplyScalar(1+.032*Math.sin(36*n.x+8*Math.sin(7*n.z))*Math.cos(29*n.y))
  return c
}
for (let i=0;i<surface.count;i++) {
  const n=new T.Vector3().fromBufferAttribute(surface,i).normalize()
  shades.push(...terrainTint(n,profiles[i]).toArray())
}
globe.computeVertexNormals()
globe.setAttribute('color',new T.Float32BufferAttribute(shades,3))
const scene = new T.Group()
const felt = new T.MeshStandardMaterial({ name:'world_felt', vertexColors:true })
const terrain = new T.Mesh(globe,new T.MeshStandardMaterial({name:'planet_surface',vertexColors:true}))
terrain.name = 'continents'
scene.add(terrain)
const batches = new Map()
function add(region, geometry, tint, matrix) {
  geometry.applyMatrix4(matrix)
  const count = geometry.attributes.position.count
  const color = new T.Color(tint ?? '#ffffff')
  const values = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) color.toArray(values, i * 3)
  if (tint !== null || !geometry.attributes.color) geometry.setAttribute('color', new T.BufferAttribute(values,3))
  if (!geometry.attributes.uv) geometry.setAttribute('uv', new T.BufferAttribute(new Float32Array(count*2),2))
  if (!batches.has(region)) batches.set(region, [])
  batches.get(region).push(geometry)
}
globalThis.FileReader = class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then(value=>{this.result=value; this.onloadend?.()}) }
}
const {models: waterModels, contains: inWaterway, wetChannel, mouthBedHeight, river, waterway, crossingFrames} = await buildWaterway(path,parts[75],[parts[76],parts[77]],radius,desert,coastline.water)
const mouthFloor = new T.Vector3()
const mouthDirection = new T.Vector3().fromArray(waterway.focus.mouth).normalize()
for (let i=0;i<surface.count;i++) {
  const originalRadius=mouthFloor.fromBufferAttribute(surface,i).length()
  mouthFloor.normalize()
  if (mouthFloor.dot(mouthDirection)<.93) continue
  mouthFloor.setLength(mouthBedHeight(mouthFloor,originalRadius))
  surface.setXYZ(i,mouthFloor.x,mouthFloor.y,mouthFloor.z)
}
globe.computeVertexNormals()
bindOceanData(globe,profiles,waterway.joins.at(-1))
await exportOceanShell()
const shorelineRocks=coastalRocks(coastline,inWaterway)
if (shorelineRocks) {
  shorelineRocks.setIndex(Array.from({length:shorelineRocks.attributes.position.count},(_, i)=>i))
  const mesh=new T.Mesh(shorelineRocks,felt)
  mesh.name='rocky-coast'
  scene.add(mesh)
}
await exportCoastAssets(coastline)

// Keep each affected tree near its original grove, outside the widened banks and bridge approaches.
const treePositions = parts.slice(1,67).map(root=>root.position.clone())
function treeSite(slot) {
  const origin=treePositions[slot-1]
  const up=origin.clone().normalize()
  if (!inWaterway(up,.045)) return origin
  const east=new T.Vector3(up.z,0,-up.x).normalize()
  const north=new T.Vector3().crossVectors(up,east)
  for(let distance=.04;distance<1;distance+=.035) {
    for(let i=0;i<32;i++) {
      const angle=2*Math.PI*i/32
      const n=origin.clone().addScaledVector(east,distance*Math.cos(angle))
        .addScaledVector(north,distance*Math.sin(angle)).normalize()
      const r=radius(n)
      const p=n.clone().multiplyScalar(r)
      if(r>3.03 && !inWaterway(n,.055) &&
        treePositions.every((q,j)=>j===slot-1 || q.distanceTo(p)>.16) &&
        parts.slice(76,84).every(q=>q.position.distanceTo(p)>.25)) {
        treePositions[slot-1]=p
        return p
      }
    }
  }
  throw Error('No dry bank site for tree '+slot)
}
const forests = { broadleaf_a: [], broadleaf_b: [], broadleaf_c: [] }
for (let slot=1; slot<=66; slot++) {
  const root = parts[slot]
  const north = root.position.y > .95
  const south = root.position.y < -.85
  const variant = north ? 'broadleaf_a' : south ? 'broadleaf_c' : 'broadleaf_b'
  const region = north ? 'north-forest' : south ? 'south-forest' : 'grove'
  const yaw = random()*Math.PI*2
  const site = treeSite(slot)
  const align = new T.Quaternion().setFromUnitVectors(root.position.clone().normalize(),site.clone().normalize())
  const rotation = align.multiply(root.quaternion).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0), yaw))
  const bridgeClearance = Math.min(...[76,77].map(i => site.distanceTo(parts[i].position)))
  const edgeScale = T.MathUtils.lerp(.64,1,smooth(bridgeClearance,.16,.29))
  forests[variant].push({id:'tree-'+slot,region,position:site.toArray(),
    quaternion:rotation.toArray(),scale:root.scale.x*edgeScale})
}
const treeModels = []
for (const [asset,instances] of Object.entries(forests)) {
  for (const lod of [0,1,2]) {
    treeModels.push({...await publishDetailedTree(path,asset,lod),role:'tree',instances})
  }
}
const catSlots = parts.slice(78,84)
const catRoots = catSlots.map(part=>part.position)
const {models:facilityModels, facilities} = await buildCatFacilities(path,radius,inWaterway,
  parts.slice(68,75),treePositions,catRoots)
const catActivities = buildCatActivities(facilities,radius,inWaterway,treePositions,catRoots)

const {models:edgeModels,focus:desertFocus}=await buildDesertEdge(path,radius,inWaterway,
  [...treePositions,...parts.slice(76,84).map(part=>part.position)])
const bridges = ['north','south'].map(buildBridge)
const crossings = []
for (const [index, entityId] of ['creek-north-bridge','creek-south-bridge'].entries()) {
  const {matrix:pose,focus, ...alignment}=crossingFrames[index]
  const {bridge,deckHeight,footfall,width,id}=bridges[index]
  for(const part of [...bridge.children]) {
    part.geometry.applyMatrix4(pose)
    scene.add(part)
  }
  const worldPoint = (x,y,z) => new T.Vector3(x,y,z).applyMatrix4(pose).toArray()
  const deck = [-footfall,-.044,0,.044,footfall].map(z=>{
    const height=deckHeight(z)
    return [worldPoint(-width*.49,height,z),worldPoint(width*.49,height,z)]
  })
  crossings.push({entityId,assetId:id,...alignment,center:focus,deck,
    connections:[worldPoint(0,deckHeight(-footfall),-footfall),worldPoint(0,deckHeight(footfall),footfall)]})
}
catActivities.push(buildCatWalk(bridges,crossingFrames,radius,inWaterway,wetChannel,[
  ...treePositions.map(position=>({position,radius:.05})),
  ...catRoots.map(position=>({position,radius:.14})),
  ...facilities.map(site=>({position:new T.Vector3().fromArray(site.position),radius:site.footprint})),
  ...edgeModels.filter(model=>model.lod===0).flatMap(model=>model.instances.map(site=>({
    position:new T.Vector3().fromArray(site.position),radius:model.id.startsWith('palm') ? .08 : .05,
  }))),
]))
const landscape=await buildLandscapeDetails(path,radius,desert,inWaterway,[
  ...treePositions.map(position=>({position,radius:.112})),
  ...catRoots.map(position=>({position,radius:.115})),
  ...facilities.map(site=>({position:new T.Vector3().fromArray(site.position),radius:site.footprint})),
  ...edgeModels.filter(model=>model.lod===0).flatMap(model=>model.instances.map(site=>({
    position:new T.Vector3().fromArray(site.position),radius:model.id.startsWith('palm') ? .112 : .042,
  }))),
],catActivities)
const sceneCatScale = catSlots[0].getWorldScale(new T.Vector3()).x
catActivities.push(buildCatRoutine(catActivities,sceneCatScale,radius,inWaterway,[
  ...treePositions.map(position=>({position,radius:.055})),
  ...catRoots.map(position=>({position,radius:.112})),
  ...facilities.map(site=>({position:new T.Vector3().fromArray(site.position),radius:site.footprint})),
  ...edgeModels.filter(model=>model.lod===0).flatMap(model=>model.instances.map(site=>({
    position:new T.Vector3().fromArray(site.position),radius:model.id.startsWith('palm') ? .10 : .033,
  }))),
  ...landscape.occupied,
]))
const stationNormal = new T.Vector3(.25,1.35,2.77).normalize()
const stationPosition = stationNormal.clone().multiplyScalar(radius(stationNormal)+.003)
const stationScale = .38
const stationClearance = .15
if (radius(stationNormal)<3.029 || inWaterway(stationNormal,stationClearance) ||
  landscape.occupied.some(site=>site.position.distanceTo(stationPosition)<site.radius+stationClearance) ||
  catActivities.some(track=>[...track.steps,...(track.returnSteps??[])].some(step=>
    step.points.some(point=>new T.Vector3().fromArray(point).distanceTo(stationPosition)<stationClearance)))) {
  throw Error('Water station needs a dry clearing away from landscape details and cat paths')
}
const waterStation = {position:stationPosition.toArray(),
  quaternion:new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),stationNormal).toArray(),scale:stationScale}
const stationEast = new T.Vector3().crossVectors(new T.Vector3(0,1,0),stationNormal).normalize()
const stationNorth = new T.Vector3().crossVectors(stationNormal,stationEast)
const stationCatPath = Array.from({length:38},(_,index)=>{
  const angle = (42 + index) * Math.PI / 60
  const direction = stationPosition.clone().addScaledVector(stationEast,.255*Math.cos(angle))
    .addScaledVector(stationNorth,.235*Math.sin(angle)).normalize()
  return direction.multiplyScalar(radius(direction)+.003)
})
function stationPathClear(point) {
  const direction = point.clone().normalize()
  return !(radius(direction)<3.025 || inWaterway(direction,.075) ||
    treePositions.some(tree=>tree.distanceTo(point)<.14) ||
    catRoots.some(cat=>cat.distanceTo(point)<.20) ||
    landscape.occupied.some(site=>site.position.distanceTo(point)<site.radius+.06))
}
if(!stationCatPath.every(stationPathClear)) throw Error('Water station cat path needs a clear dry route')
const stationOut = sampledWalk('walk',stationCatPath,undefined,.19)
const stationBack = sampledWalk('walk',[...stationCatPath].reverse(),undefined,.19)
const waterStationCat = {scale:sceneCatScale,steps:[stationOut,
  {kind:'turn',points:[stationOut.points.at(-1)],facing:stationBack.facing,duration:.6},
  stationBack,{kind:'turn',points:[stationBack.points.at(-1)],facing:stationOut.facing,duration:.6}]}
const {specs:polarModels,nearIce} = await buildPolar(path,[parts[2834],parts[2844]],radius,inWaterway)
const roamingCats = buildRoamingCats([catRoots[3],catRoots[0],catRoots[4]],sceneCatScale,globe,radius,coastline,inWaterway,[
  ...Object.values(forests).flatMap(instances=>instances.map(site=>({
    position:new T.Vector3().fromArray(site.position),radius:Math.max(.055,site.scale*.13),
  }))),
  ...edgeModels.filter(model=>model.lod===0).flatMap(model=>model.instances.map(site=>({
    position:new T.Vector3().fromArray(site.position),radius:model.id.startsWith('palm') ? .10 : .06,
  }))),
  ...facilities.map(site=>({position:new T.Vector3().fromArray(site.position),radius:site.footprint})),
  ...crossings.map(site=>({position:new T.Vector3().fromArray(site.center),radius:.17})),
  ...landscape.occupied,
  {position:stationPosition,radius:.17},
],[...catActivities,waterStationCat],nearIce)
// Project the local relief onto the existing terrain so its edges meet the ground.
const shelters = new Map(['grass_slope_a','grass_slope_b'].map(asset=>{
  const site=landscape.landforms.find(landform=>landform.asset===asset).instances[0]
  return [site,[]]
}))
for (const {asset,instances} of landscape.landforms) {
  const sourceFile='素材/星球/技术规划/阶段2交付/export/'+asset.slice(0,-2)+'/'+asset+'.glb'
  const bytes=await readFile(sourceFile)
  const {scene:source}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')
  source.updateMatrixWorld(true)
  for(const site of instances) {
    const origin=new T.Vector3().fromArray(site.position)
    const q=new T.Quaternion().fromArray(site.quaternion)
    source.traverse(part=>{
      if (!part.isMesh) return
      const shape=part.geometry.clone().applyMatrix4(part.matrixWorld)
      const verts=shape.attributes.position, tints=shape.attributes.color
      const p=new T.Vector3(), tint=new T.Color()
      for(let i=0;i<verts.count;i++){
        p.fromBufferAttribute(verts,i)
        const height=p.y*site.scale
        p.y=0
        p.multiplyScalar(site.scale).applyQuaternion(q).add(origin).normalize()
        const profile=coastline.shape(p)
        // The low shoulder fades from the tinted patch into the surrounding soil.
        tint.setRGB(tints.getX(i),tints.getY(i),tints.getZ(i))
        tint.lerp(terrainTint(p,profile),1-smooth(height,.003,.040))
        tints.setXYZ(i,tint.r,tint.g,tint.b)
        p.multiplyScalar(profile.height+height-.003)
        verts.setXYZ(i,p.x,p.y,p.z)
      }
      shape.computeVertexNormals()
      add(site.region,shape,null,new T.Matrix4())
      shelters.get(site)?.push(new T.Mesh(shape))
    })
  }
}
const catSpec = manifest.models.find(model=>model.id==='cat_a')
const volcanoModels = await buildVolcano(path,radius)

// Let the station cat follow each hill's actual surface into the grass and back.
const blooms=landscape.models.filter(spec=>spec.id.startsWith('flower_')&&spec.lod===0)
  .flatMap(spec=>spec.instances.map(site=>new T.Vector3().fromArray(site.position)))
const solidSites=landscape.occupied.filter(site=>blooms.every(bloom=>site.position.distanceToSquared(bloom)>.00015))
const shelterRay=new T.Raycaster()

function shelterVisit(shelter, meshes) {
  const center=new T.Vector3().fromArray(shelter.position)
  const obstacles=solidSites.filter(site=>site.position.distanceToSquared(center)>.00015)
  const ground=point=>{
    const normal=point.clone().normalize()
    const base=radius(normal)
    // Check the sphere direction: path candidates can start at a different radius.
    if (normal.clone().multiplyScalar(base).distanceToSquared(center)>.12) return normal.multiplyScalar(base+.003)
    shelterRay.set(normal.clone().multiplyScalar(3.4),normal.clone().negate())
    const hill=shelterRay.intersectObjects(meshes,false)[0]?.point.length() ?? 0
    return normal.multiplyScalar(Math.max(base,hill)+.003)
  }
  const safe=point=>{
    const direction=point.clone().normalize()
    return !(radius(direction)<3.025 || inWaterway(direction,.075) ||
      point.distanceTo(stationPosition)<.20 ||
      treePositions.some(tree=>tree.distanceTo(point)<.14) ||
      catRoots.some(cat=>cat.distanceTo(point)<.20) ||
      obstacles.some(site=>site.position.distanceTo(point)<site.radius+.06))
  }
  const hidePoint=ground(center)
  const path=routeOnLand(stationCatPath.at(-1),hidePoint,ground,safe)
  const threshold=path.findIndex(point=>point.distanceTo(hidePoint)<.095)
  if(threshold<1 || threshold>=path.length-1) throw Error('草丘需要一段可步行的入口：'+shelter.id)
  const approach=path.slice(0,threshold+1)
  const enter=path.slice(threshold)
  const duckIn=sampledWalk('enter',enter,undefined,.16)
  const sneakOut=sampledWalk('exit',[...enter].reverse(),undefined,.16)
  return [
    sampledWalk('walk',approach,undefined,.20),
    duckIn,
    {kind:'settle',points:[hidePoint.toArray()],facing:duckIn.facing,duration:2.8,grassShelter:true},
    {kind:'wake',points:[hidePoint.toArray()],facing:sneakOut.facing,duration:.60,grassShelter:true},
    sneakOut,
    sampledWalk('walk',[...approach].reverse(),undefined,.20),
  ]
}

waterStationCat.steps.splice(1,0,...[...shelters].flatMap(([site,meshes])=>shelterVisit(site,meshes)))

for (const [name,geometries] of batches) {
  const mesh = new T.Mesh(mergeGeometries(geometries),felt)
  mesh.name = name
  scene.add(mesh)
}
// Pack linear-space colors for transport and keep mobile GPU buffers compact.
for (const mesh of scene.children) {
  const colors = mesh.geometry.attributes.color
  mesh.geometry.setAttribute('color', new T.Uint8BufferAttribute(
    Uint8Array.from(colors.array, value=>Math.round(255*T.MathUtils.clamp(value,0,1))),3,true))
}
const binary = Buffer.from(await new GLTFExporter().parseAsync(scene,{binary:true}))
const sha256 = hash(binary)
const triangles = scene.children.reduce((sum,m)=>sum+m.geometry.index.count/3,0)
const url = 'world-'+sha256.slice(0,10)+'.glb'
await writeFile(path+url,binary)
const waterStationModel = await buildWaterStationModel(path)
const clouds = await buildCloudModels(path, radius)
const shoreline = {
  island:coastline.island.clone().multiplyScalar(radius(coastline.island)).toArray(),
  overview:coastline.island.clone().lerp(coastline.mainland,.53).setLength(3).toArray(),
  rocks:coastline.rocky.clone().multiplyScalar(3.025).toArray(),
}
// The world build integrates the stage 2 library, so it must not inherit the stage 1 sample status.
const worldStatus = {
  assetStatus:'phase2_library_integrated_candidate_pending_review',
  limits:[
    '世界网格由已确认白模重采样并程序化生成；场景资产来自阶段2导出GLB，饮水舱来自CAD模型，猫咪沿用阶段0基线模型',
    '全部GLB无贴图、动画与骨骼，毛绒质感由运行时材质与着色器生成；KTX2链路暂未验证，使用PNG与WebP',
    '资产库目标34类66变体，当前导出32类64变体；猫骨骼动画、美术确认与iPhone实机验收在后续阶段',
  ],
}
const revision = hash(Buffer.from([sha256, JSON.stringify(clouds), JSON.stringify(treeModels), JSON.stringify(edgeModels), JSON.stringify(volcanoModels), JSON.stringify(polarModels), JSON.stringify(facilityModels), JSON.stringify(facilities), JSON.stringify(catActivities), JSON.stringify(waterModels), JSON.stringify(crossings), JSON.stringify(shoreline), JSON.stringify(landscape.models), JSON.stringify(landscape.focus), JSON.stringify(waterStation), JSON.stringify(waterStationCat), JSON.stringify(roamingCats), waterStationModel.sha256].join('/')))
await writeFile(path+'world.json',JSON.stringify({...manifest,...worldStatus,crossings,facilities,catActivities,demoCat:{...catSpec,placement:null},river,waterway,shoreline,desertFocus,landscapeFocus:landscape.focus,landforms:landscape.landforms,waterStation,waterStationModel,waterStationCat,roamingCats,version:'world-'+revision.slice(0,8),models:[{
  id:'world',role:'ground',placement:null,url,sha256,bytes:binary.length,triangles,meshes:scene.children.length
},...clouds,...treeModels,...waterModels,...edgeModels,...volcanoModels,...polarModels,...facilityModels,...landscape.models]},null,2)+'\n')
console.log({url,triangles,bytes:binary.length})
