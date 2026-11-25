import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const base = resolve('public/planet-preview')
const manifest = JSON.parse(readFileSync(resolve(base, 'manifest.json')))
const hash = data => createHash('sha256').update(data).digest('hex')
assert.equal(hash(readFileSync('output/planets/cat-planet-whitebox.glb')), manifest.reference.whiteboxSha256)
const loaded = new Map(), files = []
let maxRadialDeg = 0, expandedTriangles = 0
for (const entry of [...manifest.textures, ...manifest.models]) {
  const bytes = readFileSync(resolve(base, entry.url))
  assert.equal(bytes.length, entry.bytes)
  assert.equal(hash(bytes), entry.sha256)
  files.push({ url: entry.url, sha256: entry.sha256, bytes: bytes.length })
  if (!entry.role) continue
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  const gltf = await new GLTFLoader().parseAsync(buffer, '')
  let triangles = 0
  gltf.scene.traverse(o => { if (o.isMesh) triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3 })
  assert.equal(triangles, entry.triangles)
  expandedTriangles += triangles * (entry.instances?.length ?? 1)
  if (entry.placement) {
    gltf.scene.position.fromArray(entry.placement.position)
    gltf.scene.quaternion.fromArray(entry.placement.quaternion)
    gltf.scene.scale.setScalar(entry.placement.scale)
  }
  gltf.scene.updateMatrixWorld(true)
  loaded.set(entry.id, gltf.scene)
  for (const placement of entry.instances ?? []) {
    const up = new T.Vector3(0, 1, 0).applyQuaternion(new T.Quaternion().fromArray(placement.quaternion))
    const radial = new T.Vector3().fromArray(placement.position).normalize()
    maxRadialDeg = Math.max(maxRadialDeg, T.MathUtils.radToDeg(up.angleTo(radial)))
  }
}
assert.ok(maxRadialDeg < .0001)
// Verify real exported water triangles face away from the planet centre.
let minOutwardDot = 1
for (const name of ['river_water_b_0', 'river_water_b_1']) loaded.get(name).traverse(o => {
  if (!o.isMesh) return
  const pos = o.geometry.attributes.position, ix = o.geometry.index
  for (let i = 0; i < ix.count; i += 3) {
    const points = [0, 1, 2].map(k => new T.Vector3().fromBufferAttribute(pos, ix.getX(i + k)).applyMatrix4(o.matrixWorld))
    const normal = points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).normalize()
    const centre = points[0].clone().add(points[1]).add(points[2]).normalize()
    minOutwardDot = Math.min(minOutwardDot, normal.dot(centre))
  }
})
assert.ok(minOutwardDot > .95, 'Water winding must face outward')
function meshOf(root) { let found; root.traverse(o => { if (o.isMesh && !found) found = o }); return found }
const left = meshOf(loaded.get('river_water_b_0')), right = meshOf(loaded.get('river_water_b_1'))
let seamPositionPU = 0, seamUV = 0
for (let i = 0; i < 7; i++) {
  const end = left.geometry.attributes.position.count - 7 + i
  const a = new T.Vector3().fromBufferAttribute(left.geometry.attributes.position, end).applyMatrix4(left.matrixWorld)
  const b = new T.Vector3().fromBufferAttribute(right.geometry.attributes.position, i).applyMatrix4(right.matrixWorld)
  seamPositionPU = Math.max(seamPositionPU, a.distanceTo(b))
  const u = new T.Vector2().fromBufferAttribute(left.geometry.attributes.uv, end)
  const v = new T.Vector2().fromBufferAttribute(right.geometry.attributes.uv, i)
  seamUV = Math.max(seamUV, u.distanceTo(v))
}
assert.equal(seamPositionPU, 0)
assert.equal(seamUV, 0)
const result = { status: 'passed', version: manifest.version, modelCount: loaded.size, expandedTriangles, maxRadialDeg, minWaterOutwardDot: minOutwardDot, seamPositionPU, seamUV, referenceUnchanged: true, files }
writeFileSync('素材/星球/技术规划/阶段1交付/reports/asset-validation.json', JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result, null, 2))
