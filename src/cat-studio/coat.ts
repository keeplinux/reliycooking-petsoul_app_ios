import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { PreviewManifest } from '../planet-preview/types'

import { decodeCatCoat, encodeCatCoat, refineCatMesh } from './coatGeometry'
import type { CatCoat } from './coatData'

const assetBase = import.meta.env.BASE_URL + 'planet-preview/'
const paintCell = 0.08

type Stroke = Map<number, [number, number, number]>
const cellKey = (x: number, y: number, z: number) => x + ',' + y + ',' + z

async function readCatModel(signal: AbortSignal) {
  const manifest = await fetch(assetBase + 'world.json', { signal })
  if (!manifest.ok) throw Error('猫咪模型索引加载失败')
  const { demoCat }: Pick<PreviewManifest, 'demoCat'> = await manifest.json()
  if (!demoCat) throw Error('找不到猫咪模型')
  const asset = await fetch(assetBase + demoCat.url, { signal })
  if (!asset.ok) throw Error('猫咪模型加载失败')
  return { source: (await new GLTFLoader().parseAsync(await asset.arrayBuffer(), assetBase)).scene, asset: demoCat.url }
}

export async function buildPaintableCat(signal: AbortSignal, saved?: CatCoat) {
  const { source, asset } = await readCatModel(signal)
  const sourceGeometries = new Set<T.BufferGeometry>()
  const sourceMaterials = new Set<T.Material>()
  const parts: T.BufferGeometry[] = []
  const refinedParts: T.BufferGeometry[] = []
  const facialParts: T.BufferGeometry[] = []
  let pickGeometry: T.BufferGeometry | null = null
  let faceGeometry: T.BufferGeometry | null = null
  let denseGeometry: T.BufferGeometry | null = null
  try {
    source.updateMatrixWorld(true)
    const bounds = new T.Box3().setFromObject(source)
    const center = bounds.getCenter(new T.Vector3())
    const scale = 1.45 / bounds.getSize(new T.Vector3()).y
    const modelToStage = new T.Matrix4().makeScale(scale, scale, scale)
    modelToStage.setPosition(-center.x * scale, -bounds.min.y * scale, -center.z * scale)
    source.traverse(object => {
      if (!(object instanceof T.Mesh)) return
      sourceGeometries.add(object.geometry)
      const mats: T.Material[] = Array.isArray(object.material) ? object.material : [object.material]
      mats.forEach(material => sourceMaterials.add(material))
      if (signal.aborted) return
      const geometry = object.geometry.clone().applyMatrix4(modelToStage.clone().multiply(object.matrixWorld))
      if (object.name === 'face') {
        facialParts.push(geometry)
      } else {
        parts.push(geometry)
        refinedParts.push(refineCatMesh(object, new Map(), 0).applyMatrix4(modelToStage.clone().multiply(object.matrixWorld)))
      }
    })
    signal.throwIfAborted()
    pickGeometry = mergeGeometries(parts)
    faceGeometry = mergeGeometries(facialParts)
    denseGeometry = mergeGeometries(refinedParts)
    if (!pickGeometry || !faceGeometry || !denseGeometry) throw Error('猫咪模型缺少可编辑的网格')
    return createCoat(pickGeometry, faceGeometry, denseGeometry, asset, saved)
  } catch (error) {
    pickGeometry?.dispose()
    faceGeometry?.dispose()
    denseGeometry?.dispose()
    throw error
  } finally {
    parts.forEach(geometry => geometry.dispose())
    refinedParts.forEach(geometry => geometry.dispose())
    facialParts.forEach(geometry => geometry.dispose())
    sourceGeometries.forEach(geometry => geometry.dispose())
    sourceMaterials.forEach(material => material.dispose())
  }
}

function createCoat(pickGeometry: T.BufferGeometry, faceGeometry: T.BufferGeometry, geometry: T.BufferGeometry, asset: string, saved?: CatCoat) {
  const positions = geometry.getAttribute('position') as T.BufferAttribute
  const normals = geometry.getAttribute('normal') as T.BufferAttribute
  const colors = geometry.getAttribute('color') as T.BufferAttribute
  const originalColors = (colors.array as Float32Array).slice()
  const tint = new T.Color()
  for (const [index, color] of decodeCatCoat(saved, asset)) {
    if (index >= colors.count) continue
    tint.setHex(color)
    colors.setXYZ(index, tint.r, tint.g, tint.b)
  }
  colors.setUsage(T.DynamicDrawUsage)
  const coatMaterial = new T.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.86, sheen: 0.58, sheenColor: new T.Color('#e5cab0'), sheenRoughness: 0.82,
  })
  // Keep the model's muzzle, nose and eyes clear when painting the coat.
  const faceMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.58 })
  const coat = new T.Mesh(geometry, coatMaterial)
  const face = new T.Mesh(faceGeometry, faceMaterial)
  coat.castShadow = face.castShadow = true
  coat.receiveShadow = face.receiveShadow = true
  const model = new T.Group()
  model.add(coat, face)

  const paintTarget = new T.Mesh(pickGeometry, coatMaterial)
  paintTarget.updateMatrixWorld()
  const hitTargets = [paintTarget, face]
  const cells = new Map<string, number[]>()
  for (let i = 0; i < positions.count; i++) {
    const key = cellKey(Math.floor(positions.getX(i) / paintCell), Math.floor(positions.getY(i) / paintCell), Math.floor(positions.getZ(i) / paintCell))
    const vertices = cells.get(key)
    if (vertices) vertices.push(i)
    else cells.set(key, [i])
  }
  const ray = new T.Raycaster()
  const point = new T.Vector3()
  const normal = new T.Vector3()
  const facingCamera = new T.Vector3()

  function stamp(pointer: T.Vector2, camera: T.Camera, radius: number, color: T.Color | null, stroke: Stroke) {
    ray.setFromCamera(pointer, camera)
    const hit = ray.intersectObjects(hitTargets, false)[0]
    if (!hit || hit.object !== paintTarget) return false
    const { x, y, z } = hit.point
    const radiusSquared = radius * radius
    let changed = false
    for (let a = Math.floor((x - radius) / paintCell); a <= Math.floor((x + radius) / paintCell); a++) {
      for (let b = Math.floor((y - radius) / paintCell); b <= Math.floor((y + radius) / paintCell); b++) {
        for (let c = Math.floor((z - radius) / paintCell); c <= Math.floor((z + radius) / paintCell); c++) {
          const vertices = cells.get(cellKey(a, b, c))
          if (!vertices) continue
          for (const index of vertices) {
            point.fromBufferAttribute(positions, index)
            const distance = point.distanceToSquared(hit.point)
            if (distance >= radiusSquared) continue
            normal.fromBufferAttribute(normals, index)
            facingCamera.copy(camera.position).sub(point)
            if (normal.dot(facingCamera) <= 0) continue
            const blend = 1 - T.MathUtils.smoothstep(Math.sqrt(distance) / radius, 0.60, 1)
            const red = colors.getX(index), green = colors.getY(index), blue = colors.getZ(index)
            const targetRed = color?.r ?? originalColors[index * 3]
            const targetGreen = color?.g ?? originalColors[index * 3 + 1]
            const targetBlue = color?.b ?? originalColors[index * 3 + 2]
            if (red === targetRed && green === targetGreen && blue === targetBlue) continue
            if (!stroke.has(index)) stroke.set(index, [red, green, blue])
            colors.setXYZ(index, T.MathUtils.lerp(red, targetRed, blend), T.MathUtils.lerp(green, targetGreen, blend), T.MathUtils.lerp(blue, targetBlue, blend))
            changed = true
          }
        }
      }
    }
    if (changed) colors.needsUpdate = true
    return changed
  }

  return {
    model,
    stamp,
    save: () => encodeCatCoat(asset, originalColors, colors),
    undo(stroke: Stroke) {
      for (const [index, color] of stroke) colors.setXYZ(index, ...color)
      colors.needsUpdate = true
    },
    dispose() {
      geometry.dispose()
      pickGeometry.dispose()
      faceGeometry.dispose()
      coatMaterial.dispose()
      faceMaterial.dispose()
    },
  }
}

export type PaintStroke = Stroke
