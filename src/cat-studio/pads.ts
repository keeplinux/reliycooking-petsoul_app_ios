import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Local paw print coordinates. +Z points toward the toes.
export const pawLobes = [
  [0, -.19, .27, .22], [-.294, .1, .086, .127], [-.108, .215, .093, .145],
  [.108, .215, .093, .145], [.294, .1, .086, .127],
]

export function makePads(foot: T.BufferGeometry) {
  const p = foot.attributes.position
  foot.computeBoundingBox()
  const bottom = foot.boundingBox!.min.y
  const box = new T.Box3()
  const point = new T.Vector3()
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) <= bottom + .009) box.expandByPoint(point.fromBufferAttribute(p, i))
  }
  const size = box.getSize(point)
  const width = size.x, length = size.z
  const center = box.getCenter(point)
  const pink = new T.Color('#f999aa')
  const patches = pawLobes.map(([x, z, rx, rz], index) => {
    const pad = new T.SphereGeometry(1, 12, 8)
    const vertices = pad.attributes.position
    const colors = new T.BufferAttribute(new Float32Array(vertices.count * 3), 3)
    for (let i = 0; i < vertices.count; i++) {
      const u = vertices.getX(i), v = vertices.getZ(i)
      const crown = index === 0 ? .23 * Math.cos(4*u) * v : 0
      vertices.setXYZ(i, u, vertices.getY(i), v + crown)
      colors.setXYZ(i, pink.r, pink.g, pink.b)
    }
    pad.scale(width * rx, .0046, length * rz)
    pad.translate(center.x + x * width, bottom + .003, center.z + z * length)
    pad.computeVertexNormals()
    pad.setAttribute('color', colors)
    return pad
  })
  const pads = mergeGeometries(patches)
  patches.forEach(part => part.dispose())
  return pads
}

// Attach after decoding paint so neither this paw nor later parts shift indices.
export function paddedFoot(foot: T.BufferGeometry) {
  const pads = makePads(foot)
  if (!foot.attributes.uv) pads.deleteAttribute('uv')
  const patch = foot.index ? pads : pads.toNonIndexed()
  const result = mergeGeometries([foot, patch])
  let lowest = 0
  const pos = patch.attributes.position
  for (let i=1; i<pos.count / pawLobes.length; i++) if (pos.getY(i)<pos.getY(lowest)) lowest=i
  result.userData.padIndex = foot.attributes.position.count + lowest
  let toe = 0
  for (let i = 1; i < pos.count; i++) {
    if (pos.getZ(i) > pos.getZ(toe)) toe = i
  }
  result.userData.toeIndex = foot.attributes.position.count + toe
  if (patch !== pads) patch.dispose()
  pads.dispose()
  return result
}
