// Run from the repository root. Child slots below belong to the audited whitebox revision.
import * as T from 'three'
import { desertWeight as desert, buildDesertEdge } from './planet-desert-edge.mjs'
import { buildCatWalk } from './planet-cat-walk.mjs'
import { buildCatActivities } from './planet-cat-activities.mjs'
import { buildCatFacilities } from './planet-cat-facilities.mjs'
import { buildPolar } from './planet-polar.mjs'
import { buildVolcano } from './planet-volcano.mjs'
import { buildWaterway } from './build-waterway.mjs'
import { publishModel } from './planet-model-file.mjs'
import { buildCloudModels } from './planet-clouds.mjs'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { MeshoptSimplifier } from 'meshoptimizer'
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
const colors = Object.fromEntries(Object.entries({
  sea:'#1177b5', shoal:'#40c6da', foam:'#c5ece4', beach:'#ecc984', meadow:'#94b34e', sand:'#edbe68'
}).map(([key, value]) => [key, new T.Color(value)]))
// Sample adjacent directions so even steep whitebox shores have visible shallow water.
function coast(n) {
  const east = new T.Vector3(n.z, 0, -n.x).normalize()
  const north = new T.Vector3().crossVectors(n, east)
  let distance = 1
  for (const axis of [east, north]) for (const sign of [-1, 1]) {
    for (const step of [.018, .042, .075]) {
      if (radius(n.clone().addScaledVector(axis, sign*step).normalize()) > 3.021) {
        distance = Math.min(distance, step)
        break
      }
    }
  }
  return 1 - smooth(distance, 0, .09)
}
const globe = new T.SphereGeometry(1, 224, 144)
const surface = globe.attributes.position, shades = []
for (let i = 0; i < surface.count; i++) {
  const n = new T.Vector3().fromBufferAttribute(surface, i).normalize()
  const r = radius(n), h = r - 3
  surface.setXYZ(i, n.x*r, n.y*r, n.z*r)
  const dry = desert(n)
  const land = colors.meadow.clone().lerp(new T.Color('#b0b55d'),smooth(dry,0,.38))
    .lerp(new T.Color('#ccba74'),smooth(dry,.24,.69)).lerp(colors.sand,smooth(dry,.56,.94))
  if (n.z < -.94) {
    const distance = 3*Math.hypot(n.x,n.y)+.018*Math.sin(26*n.x+8*n.y)
    land.lerp(new T.Color('#8c7560'),1-smooth(distance,.45,.70))
  }
  land.multiplyScalar(1+dry*.033*Math.sin(70*n.y+7*Math.sin(n.x*12)))
  const c = colors.sea.clone().lerp(colors.shoal,smooth(h,.0003,.007))
    .lerp(colors.foam,smooth(h,.005,.011)).lerp(colors.beach,smooth(h,.01,.019))
    .lerp(land,smooth(h,.017,.031))
  if (h < .009) c.lerp(colors.shoal, coast(n) * .86)
  c.multiplyScalar(1 + .032*Math.sin(36*n.x + 8*Math.sin(7*n.z))*Math.cos(29*n.y))
  shades.push(c.r,c.g,c.b)
}
globe.computeVertexNormals()
globe.setAttribute('color', new T.Float32BufferAttribute(shades, 3))
const scene = new T.Group()
const felt = new T.MeshStandardMaterial({ name:'world_felt', vertexColors:true })
const terrain = new T.Mesh(globe, felt)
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
await MeshoptSimplifier.ready
const cache = new Map()
function simplified(original, faces) {
  const key = original.uuid + '/' + faces
  if (cache.has(key)) return cache.get(key).clone()
  const p = original.attributes.position
  const indices = Uint32Array.from(original.index.array)
  const [index] = MeshoptSimplifier.simplify(indices,p.array,3,Math.min(indices.length,faces*3),.2,['Permissive'])
  const [remap,count] = MeshoptSimplifier.compactMesh(index)
  const geometry = new T.BufferGeometry()
  for (const name of ['position','normal','uv','color']) {
    const attr = original.attributes[name]
    if (!attr) continue
    const size = attr.itemSize
    const out = new Float32Array(count*size)
    for (let i = 0; i < remap.length; i++) if (remap[i] < count) out.set(attr.array.subarray(i*size,(i+1)*size),remap[i]*size)
    geometry.setAttribute(name,new T.BufferAttribute(out,size))
  }
  geometry.setIndex(new T.BufferAttribute(count<65536 ? Uint16Array.from(index) : index,1))
  cache.set(key,geometry)
  return geometry.clone()
}
globalThis.FileReader = class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then(value=>{this.result=value; this.onloadend?.()}) }
}
const {models: waterModels, contains: inWaterway, wetChannel, river, waterway, crossingFrames} = await buildWaterway(path,parts[75],[parts[76],parts[77]],radius,desert)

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
  // One draw per root also preserves the existing meadow and ice placement seed.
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
    treeModels.push({...await publishModel(path,asset,lod),role:'tree',instances})
  }
}
const catRoots = parts.slice(78,84).map(part=>part.position)
const {models:facilityModels, facilities} = await buildCatFacilities(path,radius,inWaterway,
  parts.slice(68,75),treePositions,catRoots)
const catActivities = buildCatActivities(facilities,radius,inWaterway,treePositions,catRoots)

const {models:edgeModels,focus:desertFocus}=await buildDesertEdge(path,radius,inWaterway,
  [...treePositions,...parts.slice(76,84).map(part=>part.position)])
const bridgeBytes = await readFile('素材/星球/技术规划/阶段2交付/export/bridge/bridge_a_lod1.glb')
const {scene: bridge} = await new GLTFLoader().parseAsync(
  bridgeBytes.buffer.slice(bridgeBytes.byteOffset, bridgeBytes.byteOffset+bridgeBytes.length), '')
bridge.updateMatrixWorld(true)
const crossings = []
for (const [index, entityId] of ['creek-north-bridge','creek-south-bridge'].entries()) {
  const {matrix:pose,focus, ...alignment}=crossingFrames[index]
  bridge.traverse(part=>{
    if (part.isMesh) add('bridges',part.geometry.clone(),part.material.color,pose.clone().multiply(part.matrixWorld))
  })
  const worldPoint = (x,y,z) => new T.Vector3(x,y,z).applyMatrix4(pose).toArray()
  const deck = [-.088,-.044,0,.044,.088].map(z=>{
    const height = .0195+.023*(1-(z/.092)**2)
    return [worldPoint(-.08,height,z),worldPoint(.08,height,z)]
  })
  crossings.push({entityId, assetId:'bridge_a',...alignment,center:focus,deck,connections:[worldPoint(0,.0215,-.088),worldPoint(0,.0215,.088)]})
}
catActivities.push(buildCatWalk(bridge,crossingFrames,radius,inWaterway,wetChannel,[
  ...treePositions.map(position=>({position,radius:.05})),
  ...catRoots.map(position=>({position,radius:.14})),
  ...facilities.map(site=>({position:new T.Vector3().fromArray(site.position),radius:site.footprint})),
  ...edgeModels.filter(model=>model.lod===0).flatMap(model=>model.instances.map(site=>({
    position:new T.Vector3().fromArray(site.position),radius:model.id.startsWith('palm') ? .08 : .05,
  }))),
]))
// Place the reviewed cat at the six cat roots in the full scene.
const catSpec = manifest.models.find(model=>model.id==='cat_a')
const catBytes = await readFile(path+catSpec.url)
const { scene: cat } = await new GLTFLoader().parseAsync(catBytes.buffer.slice(catBytes.byteOffset,catBytes.byteOffset+catBytes.length),'')
cat.updateMatrixWorld(true)
for (let i=78; i<=83; i++) {
  cat.traverse(part=>{
    if (!part.isMesh) return
    const shape = simplified(part.geometry.index ? part.geometry : mergeVertices(part.geometry), 750)
    add('cats',shape,null,parts[i].matrixWorld.clone().multiply(part.matrixWorld))
  })
}
const volcanoModels = await buildVolcano(path,radius)
const polarModels = await buildPolar(path,[parts[2834],parts[2844]],radius,inWaterway)

// Small landscape details use repeatable placement in planet coordinates.
const pebble = new T.SphereGeometry(1,7,5)
function tuft(region,n,height,scale,color) {
  const matrix = new T.Matrix4().compose(n.clone().multiplyScalar(radius(n)+height),
    new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),n),new T.Vector3(...scale))
  add(region,pebble.clone(),color,matrix)
}
for (let i=0; i<2300; i++) {
  const y = 2*random()-1, a = random()*Math.PI*2, w = Math.sqrt(1-y*y)
  const n = new T.Vector3(w*Math.sin(a),y,w*Math.cos(a))
  if (radius(n)<3.032 || Math.abs(y)>.86 || desert(n)>.5 || n.z<-.98) continue
  const size = .016 + .023*random()
  if (inWaterway(n,size)) continue
  tuft('meadow',n,.009,[size,size*.68,size],i%5?'#88a54b':['#eac769','#e79981','#e4e4ac'][i%3])
}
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
const clouds = await buildCloudModels(path, radius)
const revision = hash(Buffer.from([sha256, JSON.stringify(clouds), JSON.stringify(treeModels), JSON.stringify(edgeModels), JSON.stringify(volcanoModels), JSON.stringify(polarModels), JSON.stringify(facilityModels), JSON.stringify(facilities), JSON.stringify(catActivities), JSON.stringify(waterModels), JSON.stringify(crossings)].join('/')))
await writeFile(path+'world.json',JSON.stringify({...manifest,crossings,facilities,catActivities,demoCat:{...catSpec,placement:null},river,waterway,desertFocus,version:'world-'+revision.slice(0,8),models:[{
  id:'world',role:'ground',placement:null,url,sha256,bytes:binary.length,triangles,meshes:scene.children.length
},...clouds,...treeModels,...waterModels,...edgeModels,...volcanoModels,...polarModels,...facilityModels]},null,2)+'\n')
console.log({url,triangles,bytes:binary.length})
