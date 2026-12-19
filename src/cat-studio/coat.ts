import { createFur, decodeFur, encodeFur, furMask, type Groom } from './fur'
import { makePads } from './pads'
import { studioPart } from '../cat-studio/studioMesh'
import { blueAsset, loadBlue } from '../cat-studio/bluewhite'
import { validShape, type Shape } from './shape'
import { sculptFace, sculptPart } from './sculpt'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { PreviewManifest } from '../planet-preview/types'

import { decodeCatCoat, encodeCatCoat, refineCatMesh } from './coatGeometry'
import type { CatCoat } from './coatData'

const assetBase = import.meta.env.BASE_URL + 'planet-preview/'
const paintCell = 0.08
const studioFurStrands = 16

type Stroke = Map<number, [number, number, number] | number | null>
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
  const [{ source, asset }, blue] = await Promise.all([readCatModel(signal), loadBlue()])
  const sourceGeometries = new Set<T.BufferGeometry>()
  const sourceMaterials = new Set<T.Material>()
  const templates: { name: string; mesh: T.BufferGeometry; matrix: T.Matrix4 }[] = []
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
      templates.push({
        name: object.name,
        mesh: object.name === 'face' ? object.geometry.clone() : refineCatMesh(object, new Map(), 0),
        matrix: modelToStage.clone().multiply(object.matrixWorld),
      })
    })
    signal.throwIfAborted()
    // blueVersion identifies the shared Blender vertex layout. An old coat
    // stays on its original indices until the owner explicitly picks a preset.
    function usesStudio(candidate?: Shape) {
      return !!candidate && (candidate.blueVersion === 1 || saved?.asset !== asset)
    }
    let shape = validShape(saved?.shape)
    let materials = createMaterials(shape)
    function build(shape?: Shape, paint?: CatCoat) {
      const parts: T.BufferGeometry[] = []
      const pads: T.BufferGeometry[] = []
      let face: T.BufferGeometry | undefined
      const useStudio = usesStudio(shape)
      for (const [slot, { name, mesh, matrix }] of templates.entries()) {
        if (useStudio && shape) {
          const part = studioPart(blue, slot, shape, paint?.preset)
          if (name !== 'face') part.setAttribute('furMask', furMask(part, slot))
          if (name.startsWith('paw')) pads.push(makePads(part).applyMatrix4(matrix))
          part.applyMatrix4(matrix)
          if (name === 'face') face = part
          else parts.push(part)
          continue
        }
        if (name === 'face') {
          face = (shape ? sculptFace(shape) : mesh.clone()).applyMatrix4(matrix)
        } else {
          const part = shape ? sculptPart(name, mesh, shape) : mesh.clone()
          if (name !== 'face') part.setAttribute('furMask', furMask(part, slot))
          if (name.startsWith('paw')) pads.push(makePads(part).applyMatrix4(matrix))
          parts.push(part.applyMatrix4(matrix))
        }
      }
      const geometry = mergeGeometries(parts)
      parts.forEach(part => part.dispose())
      if (!geometry || !face) throw Error('猫咪模型缺少可编辑的网格')
      const feet = mergeGeometries(pads)
      pads.forEach(part => part.dispose())
      return createCoat(face, feet, geometry, useStudio ? blueAsset : asset, paint, shape, materials, scale)
    }
    let current = build(shape, saved)
    const model = new T.Group()
    let lastPaint: CatCoat | undefined
    const paints = new Map<string, CatCoat>()
    model.add(current.model)
    return {
      model,
      save: () => current.save(),
      stamp(...args: Parameters<typeof current.stamp>) {
        lastPaint = undefined
        return current.stamp(...args)
      },
      undo(stroke: Stroke) {
        lastPaint = undefined
        current.undo(stroke)
      },
      reshape(next?: Shape) {
        if (next === shape) return false
        if (Boolean(next) !== Boolean(shape)) {
          materials.coatMaterial.dispose()
          materials.faceMaterial.dispose()
          materials = createMaterials(next)
        }
        lastPaint ??= current.save()
        paints.set(lastPaint.asset, lastPaint)
        const target = usesStudio(next) ? blueAsset : asset
        const layoutChanged = target !== lastPaint.asset
        lastPaint = paints.get(target)
        const replacement = build(next, lastPaint)
        model.remove(current.model)
        current.dispose()
        shape = next
        current = replacement
        model.add(current.model)
        return layoutChanged
      },
      dispose() {
        current.dispose()
        materials.coatMaterial.dispose()
        materials.faceMaterial.dispose()
        templates.forEach(part => part.mesh.dispose())
      },
    }
  } catch (error) {
    templates.forEach(part => part.mesh.dispose())
    throw error
  } finally {
    sourceGeometries.forEach(geometry => geometry.dispose())
    sourceMaterials.forEach(material => material.dispose())
  }
}

function createMaterials(shape?: Shape) {
  const coatMaterial = new T.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.86, sheen: 0.58, sheenColor: new T.Color('#e5cab0'), sheenRoughness: 0.82,
  })
  if (shape) {
    coatMaterial.onBeforeCompile = shader => {
      shader.vertexShader = 'varying vec3 coatPoint;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\ncoatPoint = position;')
      shader.fragmentShader = 'varying vec3 coatPoint;\n' + shader.fragmentShader.replace(
        '#include <color_fragment>', `
          #include <color_fragment>
          vec3 strands = vec3(coatPoint.x + 0.13 * sin(coatPoint.y * 7.0), coatPoint.y * 0.28, coatPoint.z);
          vec3 seed = fract(floor(strands * 440.0) * vec3(0.1561, 0.1137, 0.1399));
          seed += dot(seed, seed.yzx + 31.32);
          diffuseColor.rgb *= 0.82 + 0.36 * fract((seed.x + seed.y) * seed.z);
        `)
    }
  }
  // Facial features keep the Cycles roughness hierarchy on one material:
  // pupils and irises are glossy, the nose is softer leather, and the white
  // eye reflections become emissive.
  const faceMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.58 })
  faceMaterial.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute float kind;\nvarying float vKind;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvKind = kind;')
    shader.fragmentShader = 'varying float vKind;\n' + shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        if (vKind > 0.5 && vKind < 1.5) roughnessFactor = 0.16;
        else if (vKind > 1.5 && vKind < 2.5) roughnessFactor = 0.23;
        else if (vKind > 2.5 && vKind < 3.5) roughnessFactor = 0.49;
        else if (vKind > 3.5 && vKind < 4.5) roughnessFactor = 0.4;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vKind > 2.5 && vKind < 3.5 && max(vColor.r, max(vColor.g, vColor.b)) > 0.9)
          totalEmissiveRadiance += vec3(1.0, 0.97, 0.89) * 1.2;`)
  }
  faceMaterial.customProgramCacheKey = () => 'cat-studio-face-kind'
  return { coatMaterial, faceMaterial }
}

function createCoat(faceGeometry: T.BufferGeometry, feet: T.BufferGeometry, geometry: T.BufferGeometry, asset: string, saved: CatCoat | undefined, shape: Shape | undefined, materials: ReturnType<typeof createMaterials>, scale: number) {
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
  const { coatMaterial, faceMaterial } = materials
  for (const part of [faceGeometry, feet]) {
    if (!part.getAttribute('kind')) {
      part.setAttribute('kind', new T.BufferAttribute(new Float32Array(part.getAttribute('position').count), 1))
    }
  }
  const coat = new T.Mesh(geometry, coatMaterial)
  const face = new T.Mesh(faceGeometry, faceMaterial)
  coat.castShadow = face.castShadow = true
  coat.receiveShadow = face.receiveShadow = true
  const model = new T.Group()
  const pads = new T.Mesh(feet, faceMaterial)
  model.add(coat, face, pads)
  const edits = decodeFur(saved, asset)
  const fur = shape && createFur(geometry, shape, edits, 0, scale, geometry.attributes.furMask as T.BufferAttribute, true, studioFurStrands)
  if (fur) model.add(fur.mesh)

  const paintTarget = new T.Mesh(geometry, coatMaterial)
  paintTarget.updateMatrixWorld()
  const hitTargets = [paintTarget, face, pads]
  const cells = new Map<string, number[]>()
  function indexCells() {
    for (let i = 0; i < positions.count; i++) {
      const key = cellKey(Math.floor(positions.getX(i) / paintCell), Math.floor(positions.getY(i) / paintCell), Math.floor(positions.getZ(i) / paintCell))
      const vertices = cells.get(key)
      if (vertices) vertices.push(i)
      else cells.set(key, [i])
    }
  }
  const ray = new T.Raycaster()
  const point = new T.Vector3()
  const normal = new T.Vector3()
  const facingCamera = new T.Vector3()

  function stamp(pointer: T.Vector2, camera: T.Camera, radius: number, color: T.Color | null, stroke: Stroke, brush?: Groom) {
    ray.setFromCamera(pointer, camera)
    const hit = ray.intersectObjects(hitTargets, false)[0]
    if (!hit || hit.object !== paintTarget) return false
    if (!cells.size) indexCells()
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
            if (brush) {
              const old = fur?.groom(index, brush, blend)
              if (old === undefined) continue
              if (!stroke.has(index)) stroke.set(index, old)
              changed = true
              continue
            }
            const red = colors.getX(index), green = colors.getY(index), blue = colors.getZ(index)
            const targetRed = color?.r ?? originalColors[index * 3]
            const targetGreen = color?.g ?? originalColors[index * 3 + 1]
            const targetBlue = color?.b ?? originalColors[index * 3 + 2]
            if (red === targetRed && green === targetGreen && blue === targetBlue) continue
            if (!stroke.has(index)) {
              const base = index * 3
              const pristine = red === originalColors[base] && green === originalColors[base + 1] && blue === originalColors[base + 2]
              stroke.set(index, pristine ? null : [red, green, blue])
            }
            colors.setXYZ(index, T.MathUtils.lerp(red, targetRed, blend), T.MathUtils.lerp(green, targetGreen, blend), T.MathUtils.lerp(blue, targetBlue, blend))
            fur?.touch(index)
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
    save: () => ({ ...encodeCatCoat(asset, originalColors, colors), shape, fur: encodeFur(edits) }),
    undo(stroke: Stroke) {
      for (const [index, color] of stroke) {
        if (typeof color === 'number') {
          fur?.restore(index, color)
          continue
        }
        if (color) colors.setXYZ(index, ...color)
        else colors.setXYZ(index, originalColors[index * 3], originalColors[index * 3 + 1], originalColors[index * 3 + 2])
        fur?.touch(index)
      }
      colors.needsUpdate = true
    },
    dispose() {
      geometry.dispose()
      faceGeometry.dispose()
      feet.dispose()
      fur?.dispose()
    },
  }
}

export type PaintStroke = Stroke
