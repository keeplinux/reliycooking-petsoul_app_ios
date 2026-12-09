import { CylinderGeometry, Group, Mesh, MeshStandardMaterial } from 'three'

export function createWaterDeviceModel() {
  const group = new Group()
  const base = new Mesh(
    new CylinderGeometry(0.24, 0.28, 0.12, 24),
    new MeshStandardMaterial({ color: 0xe6f2f7 }),
  )
  base.position.y = 0.06
  const tank = new Mesh(
    new CylinderGeometry(0.12, 0.15, 0.34, 20),
    new MeshStandardMaterial({ color: 0x7cc4e8 }),
  )
  tank.position.y = 0.3
  group.add(base, tank)
  return group
}
