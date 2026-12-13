import * as T from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'

const BASE = '素材/星球/技术规划/阶段2交付/export/'
const TAU = 2 * Math.PI
const UP = new T.Vector3(0, 1, 0)
const { lerp, smoothstep } = T.MathUtils
const snow = new T.Color('#f8f8fa')
const shade = new T.Color('#a9cde8')
const deep = new T.Color('#4d92ba')
const ice = new T.Color('#8fcbd9')
const crack = new T.Color('#438dbb')
const shelfColors = [snow, '#c1e5ef', ice, '#72bbd5', deep].map(color=>new T.Color(color))
const felt = new T.MeshStandardMaterial({ name: 'polar_felt', vertexColors: true, roughness: .88 })

// Each ring follows the same winding. Explicit lid centers avoid degenerate pole triangles.
function ringMesh(name, sides, rings, sample) {
  const positions = [], tint = [], uvs = [], index = []
  for (let row = 0; row <= rings; row++) {
    for (let i = 0; i < sides; i++) {
      const { p, color } = sample(row, TAU * i / sides)
      positions.push(...p.toArray())
      tint.push(...color.toArray())
      uvs.push(p.x * 1.8, p.z * 1.8)
      if (row === 0) continue
      const v = row * sides + i, next = row * sides + (i + 1) % sides
      index.push(v - sides, v, next - sides, next - sides, v, next)
    }
  }
  const first = positions.length / 3
  const center = sample(-1, 0)
  positions.push(...center.p.toArray())
  tint.push(...center.color.toArray())
  uvs.push(0, 0)
  for (let i = 0; i < sides; i++) index.push(first, i, (i + 1) % sides)
  const base = sample(-2, 0)
  positions.push(...base.p.toArray())
  tint.push(...base.color.toArray())
  uvs.push(0, 0)
  for (let i = 0; i < sides; i++) index.push(first + 1, rings * sides + (i + 1) % sides, rings * sides + i)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(tint, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  const mesh = new T.Mesh(geometry, felt)
  mesh.name = name
  return mesh
}

function iceCap(shelf, sign) {
  const anchor = UP.clone().multiplyScalar(sign * 3)
  const rotation = new T.Quaternion().setFromUnitVectors(UP, anchor.clone().normalize())
  const inverse = rotation.clone().invert()
  const positions = shelf.geometry.attributes.position
  const edge = i => new T.Vector3().fromBufferAttribute(positions, i).applyMatrix4(shelf.matrixWorld)
  const segments = (positions.count - 2) / 2
  const outer = Array.from({length: segments}, (_,i)=>edge(i*2))
  function direction(a) {
    const sector = (a / TAU * segments + segments) % segments
    const i = Math.floor(sector)
    return outer[i].clone().lerp(outer[(i + 1) % segments], sector-i)
  }
  function shape(a, t) {
    const edge = direction(a)
    const rim = edge.clone().normalize()
    const angle = UP.clone().multiplyScalar(sign).angleTo(rim) * t
    const n = new T.Vector3(rim.x,0,rim.z).normalize().multiplyScalar(Math.sin(angle))
    n.y = sign * Math.cos(angle)
    const twist = a + sign * (.30*t + .13*Math.sin(7*t+a))
    const phase = twist * (sign === 1 ? 7 : 6) + .38*Math.sin(4*a-4*t)
    const crest = .5 + .5*Math.cos(phase)
    const cleft = (1-crest)**9
    const broken = .27+.73*smoothstep(t+.12*Math.sin(3*a+1),.29,.80)
    const terraces = smoothstep(.5+.5*Math.cos(39*t-5*crest+1.4*Math.sin(3*a)), .16, .91)
    const fade = smoothstep(t,.08,.35) * (1-smoothstep(t,.87,1))
    const height = lerp(3.146,edge.length(),t**1.46)
      + fade*(.047*crest+.038*terraces-.043*cleft*broken)
    const shadow = fade*(.25*cleft+.42*(1-terraces))
    const fissure = (1-smoothstep(crest,.015,.13)) * smoothstep(t,.20,.45)
      * (1-smoothstep(t,.975,1)) * broken
    const lip = smoothstep(t,.967,1)*.20
    const color = snow.clone().lerp(shade,shadow).lerp(ice,lip).lerp(crack,.92*fissure)
    return { p:n.multiplyScalar(height), color }
  }
  function mesh(lod) {
    const sides = lod ? 80 : segments, top = lod ? 12 : 26
    return ringMesh(sign > 0 ? 'north-ice' : 'south-ice', sides, top+4,(row,a)=>{
      let sample
      if (row === -2) sample = {p:UP.clone().multiplyScalar(sign * 2.996),color:deep}
      else if (row <= top) sample = shape(a, (row + 1)/(top + 1))
      else {
        const edge = direction(a)
        const u=(row-top)/4
        const radius=lerp(edge.length(),2.996,u)
        const band = .93 + .07*Math.cos(62*a+.8*Math.sin(11*a))
        sample = {p:edge.normalize().multiplyScalar(radius),color:shelfColors[row-top].clone().multiplyScalar(band)}
      }
      sample.p.sub(anchor).applyQuaternion(inverse)
      return sample
    })
  }
  return {anchor, rotation, shape, direction, mesh}
}

function block(asset, lod) {
  const profile = {
    ice_floe_a:[.175,.128,.067,6],
    ice_floe_b:[.125,.100,.053,4],
    ice_floe_c:[.078,.072,.041,5],
    glacier_detail_a:[.149,.114,.117,6],
    glacier_detail_b:[.198,.071,.083,5],
  }[asset]
  const [width, depth, height, lobes] = profile
  const ridge = asset === 'glacier_detail_b'
  const sections = [
    [.16,.90], [.36,.84], [.55,.72], [.73,.62], [.89,.49],
    [1,.31],[1.015,.18],[1.005,.03],[.97,-.23],[.82,-.35],
  ]
  const palette = [snow,snow,snow,snow,snow,snow,shade,ice,new T.Color('#6faec8'),deep]
  return ringMesh(asset,lod ? 24 : 48,sections.length-1,(row,a)=>{
    const [r,h] = row < 0 ? [0,row === -1 ? .98 : -.37] : sections[row]
    const lobed = 1 + .08*Math.cos(lobes*a+.5) + .035*Math.cos(3*a-1.3)
    const x = r*width*lobed*Math.cos(a), z = -r*depth*lobed*Math.sin(a)
    const pillow = Math.sin((x/width+r*.38)*11+2*Math.sin(z/depth*3.4)) * .10 * Math.sin(Math.PI*r)
    const rise = ridge ? (.57 + .32*Math.sin(Math.PI*(x/width+1)*.53)) : 1
    const color = palette[row === -2 ? palette.length-1 : Math.max(0,row)].clone().lerp(shade,Math.max(0,-pillow)*1.6)
    return {p:new T.Vector3(x,height*(h*rise+pillow),z),color}
  })
}

// Project both LODs onto the walking sphere. A raised shelf must block the
// ground underneath as well as its lip, even on the low side of a cliff.
function iceFootprint(geometry, site) {
  const rotation = new T.Quaternion().fromArray(site.quaternion)
  const center = new T.Vector3().fromArray(site.position)
  const vertices = geometry.attributes.position
  const points = Array.from({length:vertices.count}, (_,i) => new T.Vector3()
    .fromBufferAttribute(vertices,i).multiplyScalar(site.scale).applyQuaternion(rotation).add(center).setLength(3))
  const box = new T.Box3().setFromPoints(points)
  const faces = []
  const indices = geometry.index.array
  for (let i=0; i<indices.length; i+=3) {
    const triangle = new T.Triangle(points[indices[i]],points[indices[i+1]],points[indices[i+2]])
    if (triangle.getArea() > 1e-10) faces.push(triangle)
  }
  const hit = new T.Vector3()
  return (p,margin) => box.distanceToPoint(p) <= margin && faces.some(face =>
    face.closestPointToPoint(p,hit).distanceToSquared(p) <= margin*margin)
}

export async function buildPolar(output, shelves, radiusAt, inWaterway) {
  const specs = []
  const footprints = []
  const sites = Object.fromEntries(['ice_floe_a','ice_floe_b','ice_floe_c','glacier_detail_a','glacier_detail_b'].map(id=>[id,[]]))
  const placement = (id,region,p,rotation,scale=1) => ({id,region,position:p.toArray(),quaternion:rotation.toArray(),scale})
  const radial = (n,a) => new T.Quaternion().setFromUnitVectors(UP,n)
    .multiply(new T.Quaternion().setFromAxisAngle(UP,a))
  async function save(asset, lod, mesh, instances, height) {
    for (const site of instances) footprints.push(iceFootprint(mesh.geometry,site))
    const name = asset+(lod ? '_lod1' : '')
    const binary = Buffer.from(await new GLTFExporter().parseAsync(mesh,{binary:true}))
    const sha256 = createHash('sha256').update(binary).digest('hex')
    const url = name+'-'+sha256.slice(0,10)+'.glb'
    const folder=BASE+asset.slice(0,-2)
    await mkdir(folder,{recursive:true})
    await writeFile(folder+'/'+name+'.glb',binary)
    await writeFile(output+url,binary)
    specs.push({id:name,role:'polar',lod,height,placement:null,instances,url,sha256,bytes:binary.length,meshes:1,triangles:mesh.geometry.index.count/3})
  }
  for (const [index,shelf] of shelves.entries()) {
    const north = index === 0
    const pole = north ? 'north' : 'south'
    const cap = iceCap(shelf,north ? 1 : -1)
    const region=pole+'-ice'
    const id=pole+'_cap_a'
    const instances=[placement(id,region,cap.anchor,cap.rotation)]
    for(const lod of [0,1]) await save(id,lod,cap.mesh(lod),instances,.85)
    const placed = []
    // Separate chains follow long ice lobes, with free water between the groups.
    for (const base of (north ? [.57,2.58,4.88] : [.95,3.26,5.55])) {
      for (let i=0;i<8;i++) {
        const a=base+(i%4-.95)*.165
        const edge=cap.direction(a)
        const offset=(i<4 ? .24 : .45)+.065*Math.sin(i*4.8+base)
        const n=edge.clone().add(new T.Vector3(edge.x,0,edge.z).normalize().multiplyScalar(offset*1.18)).normalize()
        const r=radiusAt(n)
        const id=i===0 ? 'ice_floe_a' : i%3===1 ? 'ice_floe_b' : 'ice_floe_c'
        const scale=.72+.23*(.5+.5*Math.cos(i*4.4+base))
        const p=n.clone().multiplyScalar(r+.007)
        const size=({ice_floe_a:.19,ice_floe_b:.14,ice_floe_c:.086})[id]*scale
        if (r>3.012 || inWaterway(n,size+.035) || placed.some(site=>site.p.distanceTo(p)<site.size+size+.047)) continue
        placed.push({p,size})
        sites[id].push(placement(id+'-'+pole+'-'+sites[id].length,'ice-floe',p,radial(n,a+i*2.4),scale))
      }
    }
    let cuts = 0
    for(let i=0;i<32 && cuts<2;i++){
      const a=i*TAU/32+(north ? .12 : .29)
      const edge=cap.direction(a)
      const direction=new T.Vector3(edge.x,0,edge.z).normalize()
      const n=edge.addScaledVector(direction,.20).normalize()
      const r=radiusAt(n)
      const p=n.clone().multiplyScalar(r+.007)
      if (r>3.012 || inWaterway(n,.16) ||
          placed.some(site=>site.p.distanceTo(p)<site.size+.19)) continue
      placed.push({p,size:.14})
      sites.glacier_detail_a.push(placement('ice-cut-'+pole+'-'+i,'ice-cut',p,radial(n,a-.55),.86))
      cuts++
    }
    for(const [i,a] of (north ? [.50,2.40,4.40] : [1.58,3.35,5.04]).entries()){
      const p=cap.shape(a,.72+i*.055).p
      const n=p.clone().normalize()
      p.addScaledVector(n,-.022)
      sites.glacier_detail_b.push(placement('ice-ridge-'+pole+'-'+i,'ice-ridge',p,radial(n,a+.45),1.12))
    }
  }
  for(const [id,instances] of Object.entries(sites)) {
    if (!instances.length) throw Error('No polar site for '+id)
    for(const lod of [0,1]) await save(id,lod,block(id,lod),instances,.22)
  }
  const probe = new T.Vector3()
  function nearIce(point,margin) {
    probe.copy(point).setLength(3)
    return footprints.some(contains => contains(probe,margin))
  }
  return {specs,nearIce}
}
