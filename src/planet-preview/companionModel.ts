import * as T from 'three'
import type { CatCoat } from '../cat-studio/coatData'
import { createFur, decodeFur, furMask } from '../cat-studio/fur'
import { paddedFoot } from '../cat-studio/pads'
import { studioPart } from '../cat-studio/studioMesh'
import { bindStudioLegs } from './catGait'
import { blueAsset, type loadBlue } from '../cat-studio/bluewhite'
import { sculptFace, sculptPart } from '../cat-studio/sculpt'
import { validShape } from '../cat-studio/shape'
import { decodeCatCoat, refineCatMesh, tintCatMesh } from '../cat-studio/coatGeometry'

// Both the itinerary cat and every other pet share only the immutable base rig.
// Keep the original traversal order for paint and grooming indices.
export function companionModel(root: T.Object3D, sources: T.BufferGeometry[], asset: string, blue?: Awaited<ReturnType<typeof loadBlue>>) {
  const meshes: { mesh: T.Mesh; source: T.BufferGeometry; defaultGeometry: T.BufferGeometry }[] = []
  root.traverse(mesh => {
    if (mesh instanceof T.Mesh) meshes.push({ mesh, source: sources[meshes.length], defaultGeometry: mesh.geometry })
  })
  const geometries = new Set<T.BufferGeometry>()
  const fibres: ReturnType<typeof createFur>[] = []
  function dispose() {
    for (const fur of fibres.splice(0)) fur.dispose()
    geometries.forEach(g => g.dispose())
    geometries.clear()
  }
  function apply(coat?: CatCoat) {
    dispose()
    const surfaces: { mesh: T.Mesh; offset: number; mask: T.BufferAttribute }[] = []
    const solid = coat?.solid ? new T.Color(coat.solid) : undefined
    const useStudio = coat?.asset === blueAsset && !!blue && !!validShape(coat.shape)
    const custom = useStudio || coat?.asset === asset || !!solid
    const shape = custom && validShape(coat?.shape)
    const colors = decodeCatCoat(coat, useStudio ? blueAsset : asset)
    const studioLegs: T.Mesh[] = []
    let offset = 0
    for (const [slot, { mesh, source, defaultGeometry }] of meshes.entries()) {
      mesh.geometry = custom ? source : defaultGeometry
      if (shape && mesh.name === 'face') {
        mesh.geometry = useStudio && blue ? studioPart(blue, slot, shape, coat?.preset) : sculptFace(shape)
        geometries.add(mesh.geometry)
      } else if (custom && (shape || colors.size || solid) && mesh.name !== 'face') {
        let refined: T.BufferGeometry
        if (useStudio && blue && shape) refined = studioPart(blue, slot, shape, coat?.preset)
        else if (solid && !shape) refined = tintCatMesh(mesh, solid)
        else refined = refineCatMesh(mesh, colors, offset)
        mesh.geometry = shape && !useStudio ? sculptPart(mesh.name, refined, shape) : refined
        if (shape) {
          if (!useStudio) refined.dispose()
          const attribute = mesh.geometry.attributes.color
          const tint = new T.Color()
          for (let i = 0; i < attribute.count; i++) {
            const hex = colors.get(i + offset)
            if (hex === undefined) continue
            tint.setHex(hex)
            attribute.setXYZ(i, tint.r, tint.g, tint.b)
          }
        }
        if (useStudio && slot >= 1 && slot <= 4) studioLegs.push(mesh)
        if (shape) surfaces.push({ mesh, offset, mask: furMask(mesh.geometry, slot) })
        offset += mesh.geometry.getAttribute('color').count
        geometries.add(mesh.geometry)
      }
      if (mesh.name.startsWith('paw')) {
        const foot = mesh.geometry
        mesh.geometry = paddedFoot(foot)
        if (foot !== source && foot !== defaultGeometry) {
          geometries.delete(foot)
          foot.dispose()
        }
        geometries.add(mesh.geometry)
      }
    }
    if (useStudio) bindStudioLegs(studioLegs)
    if (shape) {
      const edits = decodeFur(coat, useStudio ? blueAsset : asset)
      for (const { mesh, offset, mask } of surfaces) {
        const fur = createFur(mesh.geometry, shape, edits, offset, 1, mask, false)
        if (mesh.geometry.morphAttributes.position) fur.mesh.morphTargetInfluences = mesh.morphTargetInfluences
        mesh.add(fur.mesh)
        fibres.push(fur)
      }
    }
    return custom
  }
  return { root, apply, dispose }
}
