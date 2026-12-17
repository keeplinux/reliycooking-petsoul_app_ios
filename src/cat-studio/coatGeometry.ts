import * as T from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import type { CatCoat } from './coatData'

// Add paint samples inside each existing triangle, using the asset's own shape and normals.
function subdivideCoat(source: T.BufferGeometry) {
  const steps = 4
  const attributes = ['position', 'normal', 'color', 'uv'] as const
  const refined = new T.BufferGeometry()
  const faceCount = source.attributes.position.count / 3
  for (const name of attributes) {
    const input = source.attributes[name]
    const size = input.itemSize
    const output = new Float32Array(faceCount * steps * steps * 3 * size)
    let index = 0
    for (let face = 0; face < faceCount; face++) {
      const offset = face * 3 * size
      const sample = (i: number, j: number) => {
        const b = i / steps
        const c = j / steps
        for (let axis = 0; axis < size; axis++) {
          output[index++] = (1 - b - c) * input.array[offset + axis]
            + b * input.array[offset + size + axis] + c * input.array[offset + 2 * size + axis]
        }
      }
      for (let i = 0; i < steps; i++) {
        for (let j = 0; j < steps - i; j++) {
          sample(i, j); sample(i + 1, j); sample(i, j + 1)
          if (i + j + 1 < steps) {
            sample(i + 1, j); sample(i + 1, j + 1); sample(i, j + 1)
          }
        }
      }
    }
    refined.setAttribute(name, new T.BufferAttribute(output, size))
  }
  const indexed = mergeVertices(refined)
  refined.dispose()
  return indexed
}

export function refineCatMesh(mesh: T.Mesh, colors: ReadonlyMap<number, number>, offset: number) {
  const geometry = subdivideCoat(mesh.geometry)
  const attribute = geometry.getAttribute('color')
  const tint = new T.Color()
  for (let i = 0; i < attribute.count; i++) {
    const color = colors.get(offset + i)
    if (color === undefined) continue
    tint.setHex(color)
    attribute.setXYZ(i, tint.r, tint.g, tint.b)
  }
  return geometry
}

/** Route B fallback for the simplified native cat palettes: tint every vertex. */
export function tintCatMesh(mesh: T.Mesh, tint: T.Color) {
  const geometry = subdivideCoat(mesh.geometry)
  const attribute = geometry.getAttribute('color')
  for (let i = 0; i < attribute.count; i++) {
    attribute.setXYZ(i, tint.r, tint.g, tint.b)
  }
  return geometry
}

export function decodeCatCoat(coat: CatCoat | undefined, asset: string) {
  const colors = new Map<number, number>()
  if (coat?.asset !== asset || !coat.vertices) return colors
  try {
    const bytes = atob(coat.vertices)
    if (bytes.length % 7 !== 0) return colors
    for (let i = 0; i < bytes.length; i += 7) {
      const index = bytes.charCodeAt(i) * 2 ** 24 + bytes.charCodeAt(i + 1) * 2 ** 16 + bytes.charCodeAt(i + 2) * 256 + bytes.charCodeAt(i + 3)
      const color = bytes.charCodeAt(i + 4) * 2 ** 16 + bytes.charCodeAt(i + 5) * 256 + bytes.charCodeAt(i + 6)
      colors.set(index, color)
    }
  } catch {
    colors.clear()
  }
  return colors
}

export function encodeCatCoat(asset: string, base: Float32Array, current: T.BufferAttribute): CatCoat {
  const changed: string[] = []
  const color = new T.Color()
  for (let i = 0; i < current.count; i++) {
    const r = current.getX(i), g = current.getY(i), b = current.getZ(i)
    if (r === base[i * 3] && g === base[i * 3 + 1] && b === base[i * 3 + 2]) continue
    const hex = color.setRGB(r, g, b).getHex()
    changed.push(String.fromCharCode(i >>> 24, i >>> 16 & 255, i >>> 8 & 255, i & 255, hex >>> 16, hex >>> 8 & 255, hex & 255))
  }
  return { asset, vertices: btoa(changed.join('')) }
}
