import { Color, Float32BufferAttribute, MathUtils, Mesh, Object3D, Vector3 } from 'three'

export const ROUTINE_CAT_BREED = 'tabby'
export const NPC_CAT_BREEDS = ['siamese', 'shorthair', 'cow'] as const
export type CatBreed = typeof ROUTINE_CAT_BREED | typeof NPC_CAT_BREEDS[number]

export const catSizes: Record<CatBreed, number> = { tabby: 1, siamese: .95, shorthair: 1.055, cow: .985 }

const color = (hex: string) => new Color(hex)
const warmBrown = color('#9d7750'), deepBrown = color('#473329'), chin = color('#dfc69f')
const cream = color('#e2cba8'), seal = color('#4a3739'), blueEye = color('#497dac')
const blueGray = color('#8292a4'), lightGray = color('#a2aec0'), slate = color('#66778e')
const white = color('#eee9e3'), black = color('#252a34')
const earPink = color('#c99899'), mutedPink = color('#a88087')
const { smoothstep } = MathUtils

export function applyCatBreed(root: Object3D, breed: CatBreed) {
  const point = new Vector3(), tint = new Color()
  root.updateMatrixWorld(true)
  root.traverse(mesh => {
    if (!(mesh instanceof Mesh)) return
    const isEar = mesh.name.startsWith('ear')
    const isHead = mesh.name === 'cat_head'
    const isFace = mesh.name === 'face'
    const isPaw = mesh.name.startsWith('paw')
    const isTail = mesh.name === 'tail'
    const geometry = mesh.geometry.clone()
    const positions = geometry.attributes.position
    const old = geometry.attributes.color
    if (!old) return
    const colors = new Float32Array(positions.count * 3)
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld)
      const { x, y, z } = point
      const innerEar = isEar && old.getZ(i) > .21
      const pale = old.getY(i) > .56
      if (isFace) {
        tint.setRGB(old.getX(i), old.getY(i), old.getZ(i))
        if (breed === 'siamese' && Math.abs(x) > .02 && old.getX(i) < .1) tint.copy(blueEye)
        if (breed === 'cow' && pale) tint.copy(white)
        if (breed === 'shorthair' && pale) tint.copy(lightGray)
      } else if (innerEar) {
        tint.copy(breed === 'shorthair' || breed === 'siamese' ? mutedPink : earPink)
      } else if (breed === 'tabby') {
        const stripe = isHead || isEar
          ? Math.sin(151 * Math.abs(x) + 38 * (y - .193))
          : isTail ? Math.sin(149 * y + 48 * z) : Math.sin(133 * z + 1.8 * Math.cos(20 * x) + 15 * y)
        tint.copy(pale ? chin : warmBrown).lerp(deepBrown, smoothstep(stripe, .38, .74) * (pale ? .16 : .93))
      } else if (breed === 'siamese') {
        const mask = Math.hypot(x / .075, (y - .186) / .064)
        const points = isEar || isTail ? 1 : isPaw ? 1 - smoothstep(y, .045, .088)
          : isHead ? (1 - smoothstep(mask, .58, 1.05)) * smoothstep(z, .113, .145) : 0
        tint.copy(cream).lerp(seal, points)
      } else if (breed === 'shorthair') {
        tint.copy(blueGray).lerp(lightGray, pale ? .32 : 0).lerp(slate, isEar || isTail ? .21 : 0)
      } else {
        const patch = isHead ? Math.hypot((x + .047) / .075, (y - .23) / .097)
          : Math.min(
            Math.hypot((z + .065) / .10, (y - .175) / .094, (x - .02) / .108),
            Math.hypot((z - .073) / .073, (y - .112) / .065, (x + .058) / .082)
          )
        const edge = patch + .055 * Math.sin(123 * z + 60 * x)
        const dark = isTail || (isEar && x < 0) ? 1 : isEar ? .05 : 1 - smoothstep(edge, .89, 1.04)
        tint.copy(white).lerp(black, dark)
      }
      tint.multiplyScalar(.96 + .04 * Math.sin(33 * x + 40 * y + 26 * z) ** 2)
      tint.toArray(colors, i * 3)
    }
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
    mesh.geometry = geometry

    if (breed === 'siamese') {
      if (isHead || isFace) mesh.scale.x *= .92
      if (isEar) mesh.scale.y *= 1.11
      if (mesh.name === 'cat_body') mesh.scale.x *= .87
    }
    if (breed === 'shorthair') {
      if (isHead || isFace) mesh.scale.x *= 1.10
      if (isEar) mesh.scale.y *= .84
      if (mesh.name === 'cat_body') mesh.scale.x *= 1.12
    }
  })
  return root
}
