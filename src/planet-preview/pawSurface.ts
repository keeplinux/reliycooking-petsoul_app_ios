import * as T from 'three'
import { pawLobes } from '../cat-studio/pads'

// Index only river and sandy triangles in planet coordinates. A footfall then
// needs a short local query, not a raycast against every object in the scene.
type Patch = { triangle: T.Triangle; water: boolean }
const cell = (v: number) => Math.floor(v * 10)
const key = (x: number, y: number) => x * 128 + y

export function pawSurface(planet: T.Group) {
  const bins = new Map<number, Patch[]>()
  planet.updateWorldMatrix(true,true)
  const inverse = planet.matrixWorld.clone().invert()
  planet.traverse(mesh => {
    if (!(mesh instanceof T.Mesh)) return
    const water = mesh.userData.pickKind === 'water'
    if (!water && mesh.name !== 'continents') return
    const { position, color, _oceandata: sea } = mesh.geometry.attributes
    const index = mesh.geometry.index
    const matrix = inverse.clone().multiply(mesh.matrixWorld)
    const vertices = new Map<number,T.Vector3>()
    function vertex(i: number) {
      let v = vertices.get(i)
      if (!v) {
        v = new T.Vector3().fromBufferAttribute(position,i).applyMatrix4(matrix)
        vertices.set(i,v)
      }
      return v
    }
    const sandy = (i: number) => position.getZ(i) > 0 && (!sea || sea.getY(i) < .1)
      && color.getX(i) > .46 && color.getX(i) > color.getY(i)*1.15 && color.getZ(i) < .38
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      const a = index?.getX(i) ?? i, b = index?.getX(i+1) ?? i+1, c = index?.getX(i+2) ?? i+2
      if (!water && !(sandy(a) && sandy(b) && sandy(c))) continue
      if (water && color?.itemSize === 4 && color.getW(a) < .5) continue
      const t = new T.Triangle(vertex(a),vertex(b),vertex(c))
      const patch = { triangle: t, water }
      const x0 = cell(Math.min(t.a.x,t.b.x,t.c.x)), x1 = cell(Math.max(t.a.x,t.b.x,t.c.x))
      const y0 = cell(Math.min(t.a.y,t.b.y,t.c.y)), y1 = cell(Math.max(t.a.y,t.b.y,t.c.y))
      for (let x=x0; x<=x1; x++) for (let y=y0; y<=y1; y++) {
        const id = key(x,y)
        const list = bins.get(id)
        if (list) list.push(patch)
        else bins.set(id,[patch])
      }
    }
  })
  const candidate = new T.Vector3()
  const ray = new T.Ray()
  function sample(p: T.Vector3, water: boolean, max: number, hit: T.Vector3) {
    if (p.z < 0) return
    let best: T.Triangle | undefined
    let limit = max*max
    if (!water) ray.direction.copy(p).normalize()
    for (let x=cell(p.x-max); x<=cell(p.x+max); x++) for (let y=cell(p.y-max); y<=cell(p.y+max); y++) {
      const list = bins.get(key(x,y))
      if (!list) continue
      for (const patch of list) {
        if (water !== patch.water) continue
        const t = patch.triangle
        if (water) t.closestPointToPoint(p,candidate)
        else if (!ray.intersectTriangle(t.a,t.b,t.c,false,candidate)) continue
        const distance = candidate.distanceToSquared(p)
        if (distance >= limit) continue
        best = t
        limit = distance
        hit.copy(candidate)
      }
    }
    return best
  }
  return sample
}

export function sandTracks(planet: T.Group) {
  const capacity = 96
  const tile = document.createElement('canvas')
  tile.width = tile.height = 128
  const ctx = tile.getContext('2d')!
  for (const [x,z,rx,rz] of pawLobes) {
    const u = 64+x*128, v = 64-z*128
    const shade = ctx.createRadialGradient(u,v,0,u,v,128*Math.max(rx,rz))
    shade.addColorStop(0,'#693912')
    shade.addColorStop(.78,'#8b5223')
    shade.addColorStop(1,'#e8bc75')
    ctx.beginPath()
    ctx.ellipse(u,v,rx*128,rz*128,0,0,2*Math.PI)
    ctx.fillStyle = shade
    ctx.fill()
  }
  const map = new T.CanvasTexture(tile)
  map.colorSpace = T.SRGBColorSpace
  const positions = new T.BufferAttribute(new Float32Array(capacity*18),3)
  const colors = new T.BufferAttribute(new Float32Array(capacity*24).fill(1),4)
  const uv = new T.BufferAttribute(new Float32Array(capacity*12),2)
  const born = new Float64Array(capacity).fill(-Infinity)
  for (let i=0; i<capacity; i++) {
    uv.set([0,0,1,0,1,1,0,0,1,1,0,1],i*12)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',positions)
  geometry.setAttribute('color',colors)
  geometry.setAttribute('uv',uv)
  const material = new T.MeshBasicMaterial({map, vertexColors:true, transparent:true, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1})
  const mesh = new T.Mesh(geometry,material)
  mesh.frustumCulled = false
  mesh.raycast = () => {}
  mesh.visible = false
  planet.add(mesh)
  let cursor = 0, count = 0
  const up = new T.Vector3(), right = new T.Vector3(), forward = new T.Vector3(), vertex = new T.Vector3()
  function stamp(hit: T.Vector3, triangle: T.Triangle, heading: T.Vector3, time: number, size: number) {
    // Hind feet often land almost exactly in the preceding front print.
    for (let i = 0; i < capacity; i++) {
      if (time - born[i] > 1.4) continue
      vertex.fromBufferAttribute(positions,6*i)
      vertex.lerp(right.fromBufferAttribute(positions,6*i+2),.5)
      if (vertex.distanceToSquared(hit) < (size*.78)**2) return
    }
    triangle.getNormal(up)
    if (up.dot(hit) < 0) up.negate()
    forward.copy(heading).projectOnPlane(up).normalize()
    right.crossVectors(forward,up)
    for (let i=cursor*6; i<cursor*6+6; i++) {
      vertex.copy(hit).addScaledVector(up,.0016)
        .addScaledVector(right,(uv.getX(i)-.5)*size).addScaledVector(forward,(uv.getY(i)-.5)*size)
      positions.setXYZ(i,vertex.x,vertex.y,vertex.z)
    }
    positions.needsUpdate = true
    born[cursor] = time
    cursor = (cursor+1)%capacity
  }
  function update(time: number) {
    count = 0
    for (let i=0; i<capacity; i++) {
      const age = time-born[i]
      const opacity = .6*(1-T.MathUtils.smoothstep(age,3,8))
      if (opacity > 0) count++
      for (let j=6*i; j<6*i+6; j++) colors.setW(j,opacity)
    }
    mesh.visible = count > 0
    if (count) colors.needsUpdate = true
  }
  return { stamp, update, count: () => count, dispose() { mesh.removeFromParent(); geometry.dispose(); material.dispose(); map.dispose() } }
}
