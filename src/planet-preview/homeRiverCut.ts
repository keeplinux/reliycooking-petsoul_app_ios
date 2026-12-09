import * as T from 'three'

const size = 1024
const span = 6.4

export function shapeHomeRiverbed(planet: T.Group) {
  planet.updateWorldMatrix(true, true)
  const inverse = planet.matrixWorld.clone().invert()
  const toPlanet = new T.Matrix4(), toMesh = new T.Matrix4(), point = new T.Vector3()
  planet.traverse(object => {
    if (!(object instanceof T.Mesh)) return
    const bed = object.name.startsWith('sandy_bed')
    const bank = object.name.startsWith('riverbank')
    if (!bed && !bank) return
    const { position, uv } = object.geometry.attributes
    if (!uv) return
    toPlanet.multiplyMatrices(inverse, object.matrixWorld)
    toMesh.copy(toPlanet).invert()
    for (let i = 0; i < position.count; i++) {
      const across = T.MathUtils.clamp(uv.getY(i), 0, 1)
      const recess = bed ? .014 * (1 - Math.abs(2 * across - 1))
        : (.010 + .0025 * Math.sin(uv.getX(i) * 37.0)) * Math.sin(Math.PI * across)
      point.fromBufferAttribute(position, i).applyMatrix4(toPlanet)
      point.setLength(point.length() - recess).applyMatrix4(toMesh)
      position.setXYZ(i, point.x, point.y, point.z)
    }
    position.needsUpdate = true
    object.geometry.computeVertexNormals()
    object.geometry.computeBoundingSphere()
  })
}

export function createHomeRiverCut(planet: T.Group, center: T.Vector3) {
  const normal = center.clone().normalize()
  const right = new T.Vector3(0, 1, 0).cross(normal).normalize()
  const forward = normal.clone().cross(right)
  const axes = new T.Matrix3().set(
    right.x / span, right.y / span, right.z / span,
    forward.x / span, forward.y / span, forward.z / span,
    normal.x, normal.y, normal.z,
  )
  const data = new Uint8Array(size * size)
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3()
  const surfaceMatrix = new T.Matrix4()
  planet.updateWorldMatrix(true, true)
  const inverse = planet.matrixWorld.clone().invert()
  const pixel = (p: T.Vector3) => p.normalize().multiplyScalar(3).sub(center)
    .applyMatrix3(axes).addScalar(.5).multiplyScalar(size)
  const edge = (p: T.Vector3, q: T.Vector3, x: number, y: number) =>
    (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x)
  planet.traverse(object => {
    if (!(object instanceof T.Mesh) || !object.name.startsWith('sandy_bed')) return
    surfaceMatrix.multiplyMatrices(inverse, object.matrixWorld)
    const { position, color } = object.geometry.attributes, index = object.geometry.index
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      if (color?.itemSize === 4 && [0, 1, 2].some(j => color.getW(index?.getX(i + j) ?? i + j) < .995)) continue
      pixel(a.fromBufferAttribute(position, index?.getX(i) ?? i).applyMatrix4(surfaceMatrix))
      pixel(b.fromBufferAttribute(position, index?.getX(i + 1) ?? i + 1).applyMatrix4(surfaceMatrix))
      pixel(c.fromBufferAttribute(position, index?.getX(i + 2) ?? i + 2).applyMatrix4(surfaceMatrix))
      const direction = Math.sign(edge(a, b, c.x, c.y))
      if (!direction) continue
      const minX = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)))
      const maxX = Math.min(size, Math.ceil(Math.max(a.x, b.x, c.x)))
      const minY = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)))
      const maxY = Math.min(size, Math.ceil(Math.max(a.y, b.y, c.y)))
      for (let y = minY; y < maxY; y++) {
        for (let x = minX; x < maxX; x++) {
          const ix = x + .5, iy = y + .5
          if (direction * edge(a, b, ix, iy) >= 0 && direction * edge(b, c, ix, iy) >= 0 && direction * edge(c, a, ix, iy) >= 0) {
            data[y * size + x] = 255
          }
        }
      }
    }
  })
  const texture = new T.DataTexture(data, size, size, T.RedFormat)
  texture.needsUpdate = true
  const projected = new T.Vector3()
  const contains = (point: T.Vector3) => {
    projected.copy(point).normalize().multiplyScalar(3).sub(center).applyMatrix3(axes)
    if (projected.z <= -1.75 || Math.abs(projected.x) >= .5 || Math.abs(projected.y) >= .5) return false
    const x = Math.floor((projected.x + .5) * size)
    const y = Math.floor((projected.y + .5) * size)
    return data[y * size + x] > 127
  }
  return { texture, axes, center, contains }
}

export function applyHomeRiverCut(shader: T.WebGLProgramParametersWithUniforms, cut: ReturnType<typeof createHomeRiverCut>) {
  shader.uniforms.uRiverCut = { value: cut.texture }
  shader.uniforms.uRiverCutAxes = { value: cut.axes }
  shader.uniforms.uRiverCutOrigin = { value: cut.center }
  shader.fragmentShader = 'uniform sampler2D uRiverCut; uniform mat3 uRiverCutAxes; uniform vec3 uRiverCutOrigin;\n' + shader.fragmentShader
  shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', `
    #include <alphatest_fragment>
    vec3 riverSurface = normalize(uHomeSampleToPlanet * vHomeWorldPoint) * 3.0;
    vec3 riverCutPoint = uRiverCutAxes * (riverSurface - uRiverCutOrigin);
    if (riverCutPoint.z > -1.75 && all(lessThan(abs(riverCutPoint.xy), vec2(.50)))
        && texture2D(uRiverCut, riverCutPoint.xy + .5).r > .5) discard;
  `)
}
