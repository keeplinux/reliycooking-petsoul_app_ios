import * as T from 'three'

export function createHomeEnvironment(sunDirection: T.Vector3) {
  const width = 128, height = 64
  const data = new Uint16Array(width * height * 4)
  const ground = new T.Color('#5b6847').multiplyScalar(.29)
  const horizon = new T.Color('#edf1e4').multiplyScalar(.54)
  const sky = new T.Color('#a9c8f1').multiplyScalar(.65)
  const sun = new T.Color('#ffe7bf')
  const ray = new T.Vector3(), radiance = new T.Color()
  for (let row = 0; row < height; row++) {
    const latitude = ((row + .5) / height - .5) * Math.PI
    const radial = Math.cos(latitude)
    for (let column = 0; column < width; column++) {
      const longitude = ((column + .5) / width - .5) * 2 * Math.PI
      ray.set(Math.cos(longitude) * radial, Math.sin(latitude), Math.sin(longitude) * radial)
      const above = T.MathUtils.smoothstep(ray.y, -.15, .22)
      radiance.copy(ground).lerp(horizon, above).lerp(sky, T.MathUtils.smoothstep(ray.y, .10, .92))
      const glow = Math.pow(Math.max(0, ray.dot(sunDirection)), 42) * 1.40
      radiance.r += sun.r * glow
      radiance.g += sun.g * glow
      radiance.b += sun.b * glow
      const offset = (row * width + column) * 4
      data[offset] = T.DataUtils.toHalfFloat(radiance.r)
      data[offset + 1] = T.DataUtils.toHalfFloat(radiance.g)
      data[offset + 2] = T.DataUtils.toHalfFloat(radiance.b)
      data[offset + 3] = T.DataUtils.toHalfFloat(1)
    }
  }
  const texture = new T.DataTexture(data, width, height, T.RGBAFormat, T.HalfFloatType)
  texture.mapping = T.EquirectangularReflectionMapping
  texture.colorSpace = T.LinearSRGBColorSpace
  texture.magFilter = texture.minFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}
