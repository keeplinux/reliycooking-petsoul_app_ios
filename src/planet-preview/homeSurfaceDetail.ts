import { Float32BufferAttribute, type BufferGeometry } from 'three'

/** Generate coordinates on individual leaves, petals and stones instead of on exported UV islands. */
export function prepareHomeSurfaceDetail(geometry: BufferGeometry, material: string) {
  const leaf = material === 'foliage_flower'
  const petal = material === 'petal_felt'
  const stone = material === 'landscape_stone'
  if ((!leaf && !petal && !stone) || geometry.hasAttribute('homeDetail')) return

  const position = geometry.getAttribute('position')
  const parents = Int32Array.from({ length: position.count }, (_, index) => index)
  function find(index: number): number {
    while (parents[index] !== index) {
      parents[index] = parents[parents[index]]
      index = parents[index]
    }
    return index
  }
  function join(a: number, b: number) {
    parents[find(a)] = find(b)
  }

  // Exported meshes duplicate UV-seam vertices. Weld positions only for component lookup.
  const welded = new Map<string, number>()
  for (let i = 0; i < position.count; i++) {
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map(axis => Math.round(axis * 1e6)).join(',')
    const existing = welded.get(key)
    if (existing === undefined) welded.set(key, i)
    else join(i, existing)
  }
  const index = geometry.getIndex()
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    const a = index ? index.getX(i) : i
    join(a, index ? index.getX(i + 1) : i + 1)
    join(a, index ? index.getX(i + 2) : i + 2)
  }
  const components = new Map<number, number[]>()
  for (let i = 0; i < position.count; i++) {
    const root = find(i)
    const group = components.get(root)
    if (group) group.push(i)
    else components.set(root, [i])
  }

  const coordinates = new Array<number>(position.count * 3).fill(0)
  const replacements = new Set<number>()
  const surface = {
    position: Array.from(position.array),
    normal: Array.from(geometry.getAttribute('normal').array),
    uv: Array.from(geometry.getAttribute('uv').array),
    color: Array.from(geometry.getAttribute('color').array),
  }
  const organTriangles: number[] = []
  const primaryStone = stone
    ? Array.from(components.values()).reduce((largest, group) => group.length > largest.length ? group : largest, [])
    : undefined
  for (const group of components.values()) {
    let low = Infinity, high = -Infinity
    let centerX = 0, centerZ = 0
    for (const i of group) {
      centerX += position.getX(i) / group.length
      centerZ += position.getZ(i) / group.length
      low = Math.min(low, position.getY(i))
      high = Math.max(high, position.getY(i))
    }
    let xx = 0, xz = 0, zz = 0
    for (const i of group) {
      const x = position.getX(i) - centerX, z = position.getZ(i) - centerZ
      xx += x * x
      xz += x * z
      zz += z * z
    }
    const longitude = Math.atan2(2 * xz, xx - zz) * .5
    const hx = Math.cos(longitude), hz = Math.sin(longitude)
    let length = 0, width = 0
    for (const i of group) {
      const x = position.getX(i) - centerX, z = position.getZ(i) - centerZ
      length = Math.max(length, Math.abs(x * hx + z * hz))
      width = Math.max(width, Math.abs(z * hx - x * hz))
    }
    if (length < 1e-5 || width < 1e-5) continue
    const isLeaf = leaf && high - low < .028 && length / width > 1.55 && low > .012
    const isPetal = petal && length / width > 1.19
    if (isLeaf || isPetal) {
      const color = geometry.getAttribute('color')
      let red = 0, green = 0, blue = 0
      for (const i of group) {
        red += color.getX(i) / group.length
        green += color.getY(i) / group.length
        blue += color.getZ(i) / group.length
        replacements.add(i)
      }
      const longitudinal = length * (isLeaf ? 1.12 : 1.02)
      const transverse = width * (isLeaf ? 1.34 : 1.06)
      const thickness = Math.max(.00065, (high - low) * (isLeaf ? .19 : .31))
      const stalkHeight = (low + high) * .5
      const rows = 12, segments = 20
      const first = surface.position.length / 3
      for (let row = 0; row <= rows; row++) {
        const arc = Math.PI * row / rows, rise = Math.cos(arc), span = Math.sin(arc)
        for (let segment = 0; segment <= segments; segment++) {
          const angle = Math.PI * 2 * segment / segments
          const x = span * Math.cos(angle), z = span * Math.sin(angle)
          const taper = isLeaf ? 1 - .29 * Math.abs(x) : 1 - .10 * Math.abs(x)
          const px = x * longitudinal, pz = z * transverse * taper
          const curve = longitudinal * (isLeaf ? .18 * (1 - x * x) - .10 * z * z : .14 * x * x - .08 * z * z)
          surface.position.push(centerX + px * hx - pz * hz, stalkHeight + thickness * rise + curve,
            centerZ + px * hz + pz * hx)
          const nx = x / longitudinal, ny = rise / thickness, nz = z / transverse
          const norm = Math.hypot(nx, ny, nz)
          surface.normal.push((nx * hx - nz * hz) / norm, ny / norm, (nx * hz + nz * hx) / norm)
          surface.uv.push(x * .5 + .5, z * .5 + .5)
          surface.color.push(red, green, blue)
          coordinates.push(x, z, 1)
          if (row === rows || segment === segments) continue
          const a = first + row * (segments + 1) + segment
          const b = a + 1, c = a + segments + 1, d = c + 1
          if (row !== 0) organTriangles.push(a, b, c)
          if (row !== rows - 1) organTriangles.push(b, d, c)
        }
      }
      continue
    }
    for (const i of group) {
      const x = position.getX(i) - centerX, z = position.getZ(i) - centerZ
      const offset = i * 3
      coordinates[offset] = (x * hx + z * hz) / length
      coordinates[offset + 1] = (z * hx - x * hz) / width
      if (stone) {
        const elevation = (position.getY(i) - low) / Math.max(1e-5, high - low)
        coordinates[offset + 2] = group === primaryStone ? elevation : 0
      } else if (petal) {
        coordinates[offset + 2] = 2
      }
    }
  }
  if (organTriangles.length) {
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      const a = index ? index.getX(i) : i
      if (!replacements.has(a)) {
        organTriangles.push(a, index ? index.getX(i + 1) : i + 1, index ? index.getX(i + 2) : i + 2)
      }
    }
    geometry.setIndex(organTriangles)
    geometry.setAttribute('position', new Float32BufferAttribute(surface.position, 3))
    geometry.setAttribute('normal', new Float32BufferAttribute(surface.normal, 3))
    geometry.setAttribute('uv', new Float32BufferAttribute(surface.uv, 2))
    geometry.setAttribute('color', new Float32BufferAttribute(surface.color, 3))
    geometry.boundingBox = null
    geometry.boundingSphere = null
  }
  geometry.setAttribute('homeDetail', new Float32BufferAttribute(coordinates, 3))
}
