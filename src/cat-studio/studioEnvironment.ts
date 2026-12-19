import * as T from 'three'

// A compact warm/cool softbox environment approximating the Cycles studio
// lighting used for the cat reference renders. It feeds reflections and
// indirect ambient light while the directional lights keep the shadows.
export function createStudioEnvironment() {
  const width = 128, height = 64
  const data = new Uint16Array(width * height * 4)
  const floor = new T.Color('#8f7b62').multiplyScalar(.18)
  const horizon = new T.Color('#ead9c0').multiplyScalar(.30)
  const ceiling = new T.Color('#c4d3ed').multiplyScalar(.34)
  const lights = [
    { direction: new T.Vector3(-.45, .78, .44).normalize(), color: new T.Color('#fff0dc'), power: 1.4, sharpness: 26 },
    { direction: new T.Vector3(.62, .62, .47).normalize(), color: new T.Color('#dbe7ff'), power: .55, sharpness: 20 },
    { direction: new T.Vector3(.13, .79, -.6).normalize(), color: new T.Color('#ffe1bd'), power: 1.35, sharpness: 18 },
    { direction: new T.Vector3(-.38, .88, -.25).normalize(), color: new T.Color('#fff7ef'), power: .7, sharpness: 22 },
  ]
  const ray = new T.Vector3(), radiance = new T.Color(), glow = new T.Color()
  for (let row = 0; row < height; row++) {
    const latitude = ((row + .5) / height - .5) * Math.PI
    const radial = Math.cos(latitude)
    for (let column = 0; column < width; column++) {
      const longitude = ((column + .5) / width - .5) * 2 * Math.PI
      ray.set(Math.cos(longitude) * radial, Math.sin(latitude), Math.sin(longitude) * radial)
      const above = T.MathUtils.smoothstep(ray.y, -.15, .22)
      radiance.copy(floor).lerp(horizon, above).lerp(ceiling, T.MathUtils.smoothstep(ray.y, .1, .92))
      for (const light of lights) {
        const amount = Math.pow(Math.max(0, ray.dot(light.direction)), light.sharpness) * light.power
        if (!amount) continue
        glow.copy(light.color).multiplyScalar(amount)
        radiance.add(glow)
      }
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
