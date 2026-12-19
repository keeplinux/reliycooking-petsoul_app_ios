import * as T from 'three'
import { valueOf, type Shape } from './shape'
import type { CatCoat } from './coatData'

export type Groom = { field: 'length' | 'density' | 'reset'; value: number }

// High and low bytes are independent. 255 follows the global setting.
export const inheritFur = 0xffff
export function decodeFur(coat: CatCoat | undefined, asset: string) {
  const edits = new Map<number, number>()
  if (!coat?.fur || coat.asset !== asset || typeof coat.fur !== 'string') return edits
  try {
    const data = atob(coat.fur)
    if (data.length % 6) return edits
    for (let i = 0; i < data.length; i += 6) {
      const key = data.charCodeAt(i) * 2 ** 24 + data.charCodeAt(i+1) * 65536 + data.charCodeAt(i+2) * 256 + data.charCodeAt(i+3)
      const a = data.charCodeAt(i+4), b = data.charCodeAt(i+5)
      if ((a <= 100 || a === 255) && (b <= 100 || b === 255)) edits.set(key, a * 256 + b)
    }
  } catch { edits.clear() }
  return edits
}

export function encodeFur(edits: Map<number, number>) {
  if (!edits.size) return undefined
  return btoa([...edits.keys()].sort((a,b) => a-b).map(i => {
    const v = edits.get(i)!
    return String.fromCharCode(i >>> 24, (i >>> 16) & 255, (i >>> 8) & 255, i & 255, v >>> 8, v & 255)
  }).join(''))
}

// Compute before the editor applies its stage transform. Protect the eyes,
// muzzle, soles and the inside of the ears from long strands.
export function furMask(source: T.BufferGeometry, slot: number) {
  const p = source.attributes.position
  const weights = new Float32Array(p.count)
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), z = p.getZ(i)
    let amount = 1
    if (slot >= 1 && slot <= 4) amount = .45 * T.MathUtils.smoothstep(y, -.022, .038)
    if (slot === 5) amount = .74 * (1 - T.MathUtils.smoothstep(z, .018, .072))
    if (slot === 6 || slot === 7) amount = .25
    if (slot === 8) amount = 0
    if (slot === 9) amount = 1.12
    weights[i] = amount
  }
  return new T.BufferAttribute(weights, 1)
}

function noise(i: number) {
  let n = Math.imul(i ^ (i >>> 16), 0x45d9f3b)
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

export function createFur(source: T.BufferGeometry, shape: Shape, edits: Map<number, number>, offset: number, scale: number, mask: T.BufferAttribute, editable = true, strands = 1) {
  const length = valueOf(shape, '毛发长度'), density = valueOf(shape, '毛发密度')
  const { position, normal, color } = source.attributes
  // Only the editor needs reserved slots for adding strands mid-stroke.
  // On the planet, allocate geometry and leg morphs only for visible fibres.
  function strandLength(root: number, layer: number) {
    const key = offset + root
    const packed = edits.get(key) ?? inheritFur
    const l = ((packed >> 8) === 255 ? length : packed >> 8) / 100
    const d = ((packed & 255) === 255 ? density : packed & 255) / 100
    if (!mask.getX(root)) return 0
    const pick = layer === 0 ? noise(key * 5 + 1) : noise(key * 5 + 1 + layer * 7919)
    return pick < d ? l : 0
  }
  const active: number[] = []
  if (!editable) for (let i = 0; i < mask.count; i++) if (strandLength(i, 0)) active.push(i)
  const rootCount = editable ? mask.count : active.length
  const count = rootCount * strands
  function rootAt(slot: number) {
    const root = Math.floor(slot / strands)
    return editable ? root : active[root]
  }
  const geometry = new T.BufferGeometry()
  const points = new T.BufferAttribute(new Float32Array(count * 9), 3)
  const normals = new T.BufferAttribute(new Float32Array(count * 9), 3)
  const colors = new T.BufferAttribute(new Float32Array(count * 9), 3)
  geometry.setAttribute('position', points)
  geometry.setAttribute('normal', normals)
  geometry.setAttribute('color', colors)
  const rootPoint = new T.Vector3(), n = new T.Vector3(), side = new T.Vector3(), tip = new T.Vector3()
  const pigment = new T.Color()
  function refresh(slot: number) {
    const root = rootAt(slot)
    const layer = slot % strands
    const l = root === undefined ? 0 : strandLength(root, layer)
    const start = slot * 3
    const weight = root === undefined ? 0 : mask.getX(root)
    if (!l || root === undefined) {
      for (let j = start; j < start + 3; j++) points.setXYZ(j, 0, 0, 0)
      return
    }
    const key = offset + root
    const sampleKey = key + layer * 7919
    const a = noise(sampleKey * 5 + 2), b = noise(sampleKey * 5 + 3), c = noise(sampleKey * 5 + 4)
    rootPoint.fromBufferAttribute(position, root)
    n.fromBufferAttribute(normal, root).normalize()
    const size = scale * weight * (.001 + l * .026) * (.66 + .42 * b)
    // A tapered tuft follows the local normal and falls back towards the tail.
    tip.set((a-.5)*.72, -.84, -.53 + (b-.5)*.52).projectOnPlane(n).addScaledVector(n, .63 + .3*c)
      .normalize().multiplyScalar(size).add(rootPoint)
    side.set(a-.5, c-.5, b-.5).cross(n).normalize().multiplyScalar(scale * (.00048 + .00118*l) * (strands > 1 ? .45 : 1))
    rootPoint.addScaledVector(n, -.00038 * scale)
    points.setXYZ(start, rootPoint.x-side.x, rootPoint.y-side.y, rootPoint.z-side.z)
    points.setXYZ(start+1, rootPoint.x+side.x, rootPoint.y+side.y, rootPoint.z+side.z)
    points.setXYZ(start+2, tip.x, tip.y, tip.z)
    pigment.fromBufferAttribute(color, root)
    for (let j = start; j < start + 3; j++) {
      normals.setXYZ(j,n.x,n.y,n.z)
      const light = j === start+2 ? 1.04 + .09*c : .88 + .10*c
      colors.setXYZ(j,pigment.r*light,pigment.g*light,pigment.b*light)
    }
  }
  for (let i = 0; i < count; i++) refresh(i)
  if (count && source.morphAttributes.position) {
    geometry.morphTargetsRelative = true
    geometry.morphAttributes.position = source.morphAttributes.position.map(attr => {
      const result = new T.BufferAttribute(new Float32Array(count * 9), 3)
      for (let i = 0; i < count * 3; i++) {
        const slot = Math.floor(i / 3)
        const k = rootAt(slot)
        if (k === undefined) continue
        result.setXYZ(i, attr.getX(k), attr.getY(k), attr.getZ(k))
      }
      return result
    })
  }
  const material = strands > 1
    ? new T.MeshPhysicalMaterial({ vertexColors: true, roughness: .78, sheen: .22, sheenColor: new T.Color('#e3c9ac'), sheenRoughness: .75, side: T.DoubleSide })
    : new T.MeshStandardMaterial({ vertexColors: true, roughness: .93, side: T.DoubleSide })
  // Both sides of a fibre use the outward skin normal. Standard double-sided
  // lighting would invert it on the back, leaving black speckles on the coat.
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal *= faceDirection;')
  }
  const mesh = new T.Mesh(geometry, material)
  mesh.visible = count > 0
  mesh.name = 'coat-fibres'
  mesh.raycast = () => {}
  mesh.receiveShadow = true
  mesh.castShadow = strands > 1
  function touch(root: number) {
    if (editable) for (let layer = 0; layer < strands; layer++) refresh(root * strands + layer)
    else refresh(root)
    points.needsUpdate = normals.needsUpdate = colors.needsUpdate = true
    geometry.boundingSphere = null
  }
  function groom(i: number, brush: Groom, blend: number) {
    if (!mask.getX(i)) return
    const old = edits.get(i) ?? inheritFur
    const high = old >> 8, low = old & 255
    const lerp = (v: number) => Math.round(T.MathUtils.lerp(v, brush.value, blend))
    const next = brush.field === 'length' ? lerp(high === 255 ? length : high) * 256 + low
      : brush.field === 'density' ? high * 256 + lerp(low === 255 ? density : low) : inheritFur
    if (next === old) return
    restore(i, next)
    return old
  }
  function restore(i: number, value: number) {
    if (value === inheritFur) edits.delete(i)
    else edits.set(i, value)
    touch(i)
  }
  return { mesh, touch, groom, restore, dispose() { mesh.removeFromParent(); geometry.dispose(); material.dispose() } }
}
