import * as T from 'three'
import type { DeviceKind } from '../nav'

// Additional water units reuse the product mesh. Other product categories
// have compact, recognisable stand-ins until product CAD is available.
export function createResidentDevice(kind: DeviceKind, station: T.Object3D) {
  const root = new T.Group()
  if (kind === 'water') {
    const copy = station.clone(true)
    copy.visible = true
    copy.position.set(0, 0, 0)
    copy.quaternion.identity()
    const box = new T.Box3().setFromObject(copy)
    const size = box.getSize(new T.Vector3())
    const scale = .20 / Math.max(size.x, size.y, size.z, .001)
    copy.scale.multiplyScalar(scale)
    copy.position.set(0, -box.min.y * scale, 0)
    root.add(copy)
    return { root, dispose() {} }
  }
  const shell = new T.MeshStandardMaterial({ color: '#fff4dd', roughness: .54 })
  const glass = new T.MeshStandardMaterial({ color: '#28343a', roughness: .23 })
  const trim = new T.MeshStandardMaterial({ color: '#c88948', metalness: .25 })
  const light = new T.MeshStandardMaterial({ color: '#73d7b1', emissive: '#127255' })
  function part(material: T.Material, y: number, z: number, xSize: number, ySize: number, zSize: number, round = false) {
    const geometry = round ? new T.SphereGeometry(1, 24, 16) : new T.CylinderGeometry(1, .94, 2, 32)
    const mesh = new T.Mesh(geometry, material)
    mesh.scale.set(xSize, ySize, zSize)
    mesh.position.set(0, y, z)
    mesh.castShadow = mesh.receiveShadow = true
    root.add(mesh)
  }
  part(trim, .01, 0, .075, .011, .072)
  if (kind === 'feeder') {
    part(shell, .09, -.02, .068, .08, .061)
    part(trim, .17, -.02, .069, .006, .062)
    part(glass, .057, .036, .03, .022, .008, true)
    part(shell, .024, .07, .063, .014, .048)
    part(trim, .038, .07, .055, .004, .041)
  } else if (kind === 'litter') {
    part(shell, .092, 0, .109, .099, .10, true)
    part(glass, .093, .076, .073, .074, .033, true)
  } else if (kind === 'camera') {
    part(shell, .058, 0, .036, .047, .036)
    part(shell, .126, 0, .071, .069, .067, true)
    part(glass, .126, .049, .049, .049, .023, true)
    part(light, .126, .071, .012, .012, .004, true)
  } else {
    part(shell, .053, 0, .075, .046, .072, true)
    part(kind === 'tracker' ? light : glass, .097, 0, .032, .009, .032, true)
  }
  return { root, dispose() {
    root.children.forEach(child => { if (child instanceof T.Mesh) child.geometry.dispose() })
    for (const material of [shell, glass, trim, light]) material.dispose()
  } }
}
