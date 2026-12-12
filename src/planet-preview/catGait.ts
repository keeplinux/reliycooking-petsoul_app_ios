import { BufferAttribute, MathUtils, Mesh } from 'three'

// The original rig has ankle-height pivots. The studio mesh includes shoulders
// and hips, so bend the lower leg with relative shapes, leaving its root fixed.
export function bindStudioLegs(legs: Mesh[]) {
  if (legs.length !== 4) throw Error('猫咪四肢不完整')
  const bounds = legs.map(({ geometry }) => {
    geometry.computeBoundingBox()
    return geometry.boundingBox!
  })
  const gap = Math.min(bounds[0].min.z, bounds[1].min.z) + .065
    - (Math.max(bounds[2].max.z, bounds[3].max.z) - .085)
  const stride = MathUtils.clamp((gap - .012) / 2, 0, .024)
  legs.forEach((mesh, k) => {
    const geometry = mesh.geometry
    const p = geometry.attributes.position
    const reach = new BufferAttribute(new Float32Array(p.count * 3), 3)
    const raise = new BufferAttribute(new Float32Array(p.count * 3), 3)
    const anchor = bounds[k].max.y
    for (let i = 0; i < p.count; i++) {
      const height = (p.getY(i) - bounds[k].min.y) / (anchor - bounds[k].min.y)
      const bend = 1 - MathUtils.smoothstep(height, .15, .78)
      reach.setZ(i, stride * bend)
      raise.setY(i, .010 * (1 - MathUtils.smoothstep(height, .18, .58)))
      // Forelegs fold backward at the wrist, hocks fold forward.
      raise.setZ(i, (k < 2 ? -1 : 1) * .004 * Math.sin(Math.PI * bend))
    }
    geometry.morphTargetsRelative = true
    geometry.morphAttributes.position = [reach, raise]
    mesh.updateMorphTargets()
    geometry.computeBoundingSphere()
  })
}
