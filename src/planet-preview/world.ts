import { Matrix4, Quaternion, Vector3 } from 'three'

export const directions = [
  ['front', '正面', 0, 0, 1], ['back', '背面', 0, 0, -1],
  ['left', '左侧', -1, 0, 0], ['right', '右侧', 1, 0, 0],
  ['north', '北极', 0, 1, 0], ['south', '南极', 0, -1, 0],
] as const
export type Direction = typeof directions[number][0]
export type Pole = 'north' | 'south'

export function worldRotation(id: Direction, cameraDirection: Vector3) {
  const [, , x, y, z] = directions.find(direction => direction[0] === id)!
  const direction = new Vector3(x, y, z)
  const up = y ? new Vector3(0, 0, -y) : new Vector3(0, 1, 0)
  const origin = new Vector3()
  const from = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(direction, origin, up))
  const to = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(cameraDirection, origin, new Vector3(0, 1, 0)))
  return to.multiply(from.invert())
}

export const forestRegions = ['north-forest', 'grove', 'south-forest'] as const
export type ForestRegion = typeof forestRegions[number]

export const worldLabels: Record<string, string> = {
  'grass-hills': '草丘与缓坡', 'sand-patches': '沙地', dunes: '沙丘', 'meadow-flowers': '草原花簇',
  'meadow-stones': '毛绒石组', 'sand-stones': '毛绒石组',
  'rocky-coast': '岩石岸线',
  'north-forest': '猫爬树森林', grove: '树洞森林', 'south-forest': '茸茸松林',
  'desert-edge': '草原与沙漠交界', ridge: '攀爬山', dens: '树洞猫窝', perches: '木质猫爬架', bridges: '木桥', 'north-bridge-wood': '北桥', 'north-bridge-rope': '北桥',
  'south-bridge-wood': '南桥', 'south-bridge-rope': '南桥', cats: '猫咪',
  creek: '爪爪溪', caldera: '熔心火山', lava: '熔岩湖', 'lava-channel': '熔岩流', basalt: '火山岩块',
  'north-ice': '北极冰盖', 'south-ice': '南极冰盖',
  'ice-floe': '浮冰', 'ice-cut': '冰川断面', 'ice-ridge': '冰脊', clouds: '云朵',
}
