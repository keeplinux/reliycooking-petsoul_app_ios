import * as T from 'three'
import type { PreviewManifest } from './types'

const span = 3.5
const size = 256

export function createHomeContactField(manifest: PreviewManifest) {
  const station = manifest.waterStation
  if (!station) return
  const center = new T.Vector3().fromArray(station.position)
  const right = new T.Vector3(0, 1, 0).cross(center).normalize()
  if (right.lengthSq() === 0) right.set(1, 0, 0)
  const forward = center.clone().cross(right).normalize()
  const data = new Uint8Array(size * size).fill(255)
  const point = new T.Vector3()

  const addContact = (position: number[], halfWidth: number, halfDepth: number, strength: number) => {
    point.fromArray(position).sub(center)
    const x = (point.dot(right) / span + .5) * size
    const y = (point.dot(forward) / span + .5) * size
    const width = halfWidth * size / span
    const depth = halfDepth * size / span
    for (let row = Math.max(0, Math.floor(y - depth)); row < Math.min(size, Math.ceil(y + depth)); row++) {
      for (let column = Math.max(0, Math.floor(x - width)); column < Math.min(size, Math.ceil(x + width)); column++) {
        const radius = Math.hypot((column + .5 - x) / width, (row + .5 - y) / depth)
        const shade = 1 - strength * (1 - T.MathUtils.smoothstep(radius, .35, 1))
        const index = row * size + column
        data[index] = Math.min(data[index], Math.round(shade * 255))
      }
    }
  }

  addContact(station.position, station.scale * .37, station.scale * .32, .74)
  for (const spec of manifest.models) {
    if (!spec.instances || (spec.lod ?? 0) !== 0) continue
    const rock = spec.id.startsWith('rock_')
    const flowers = spec.id.startsWith('flower_')
    if (!rock && !flowers) continue
    for (const site of spec.instances) {
      if (point.fromArray(site.position).distanceToSquared(center) > span ** 2 * .48) continue
      const base = (spec.height ?? .1) * site.scale
      addContact(site.position, base * (rock ? .92 : .70), base * .67, rock ? .69 : .39)
    }
  }

  const texture = new T.DataTexture(data, size, size, T.RedFormat)
  texture.magFilter = texture.minFilter = T.LinearFilter
  texture.needsUpdate = true
  const axes = new T.Matrix3().set(
    right.x / span, right.y / span, right.z / span,
    forward.x / span, forward.y / span, forward.z / span,
    0, 0, 0,
  )
  return { texture, axes }
}

export type HomeContactField = NonNullable<ReturnType<typeof createHomeContactField>>

export function applyHomeContact(shader: T.WebGLProgramParametersWithUniforms, field: HomeContactField) {
  shader.uniforms.uHomeContact = { value: field.texture }
  shader.uniforms.uHomeContactAxes = { value: field.axes }
  shader.fragmentShader = 'uniform sampler2D uHomeContact; uniform mat3 uHomeContactAxes;\n' + shader.fragmentShader
  shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', `
    #include <aomap_fragment>
    vec2 homeContactUv = (uHomeContactAxes * (uHomeSampleToPlanet * vHomeWorldPoint - uHomeSampleCenter)).xy + .5;
    vec2 homeContactEdge = abs(homeContactUv - .5);
    float homeContactMask = (1.0 - smoothstep(.46, .50, max(homeContactEdge.x, homeContactEdge.y)))
      * (1.0 - vOceanData.y);
    float homeContact = mix(1.0, texture2D(uHomeContact, homeContactUv).r, homeContactMask);
    reflectedLight.indirectDiffuse *= homeContact;
    reflectedLight.indirectSpecular *= homeContact;
    reflectedLight.directDiffuse *= mix(1.0, homeContact, .36);
  `)
}
