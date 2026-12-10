import * as T from 'three'

const tileSize = 768
export const homeTurfAssets = {
  color: {
    file: 'home-turf-color-v1.webp',
    sha256: '1d8804a9952ad05ad049e6e46c37d719446a682514d6c4378a55bd4274a5ec34',
  },
  relief: {
    file: 'home-turf-relief-v1.webp',
    sha256: '8020e213392b96e87cbbac2298cbdf0f9804d04bd485f6fe2c481c04105cee2d',
  },
}

export type HomeTurf = { color: T.Texture; relief?: T.Texture }

export function createTurfTile() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = tileSize
  const ctx = canvas.getContext('2d')
  if (!ctx) return undefined

  let seed = 183018
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  ctx.fillStyle = '#223415'
  ctx.fillRect(0, 0, tileSize, tileSize)
  // Blade overlap supplies the diffuse creases that a flat noise map cannot show.
  // Draw wrapped copies where the curved blade enters a neighboring tile.
  const drawBlade = (x: number, y: number, dx: number, dy: number, width: number, hue: number, lightness: number) => {
    const length = Math.hypot(dx, dy)
    const normalX = -dy * width / length, normalY = dx * width / length
    const tipX = x + dx + length * .13, tipY = y + dy
    const bendX = x + dx * .43, bendY = y + dy * .54
    const color = ctx.createLinearGradient(x, y, tipX, tipY)
    color.addColorStop(0, `hsl(${hue + 6} 45% ${lightness * .47}%)`)
    color.addColorStop(.56, `hsl(${hue} 53% ${lightness}%)`)
    color.addColorStop(.88, `hsl(${hue - 4} 56% ${lightness * 1.27}%)`)
    color.addColorStop(1, `hsl(${hue - 8} 61% ${lightness * 1.39}%)`)
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(x - normalX, y - normalY)
    ctx.quadraticCurveTo(bendX - normalX * .98, bendY - normalY * .98, tipX, tipY)
    ctx.quadraticCurveTo(bendX + normalX, bendY + normalY, x + normalX, y + normalY)
    ctx.closePath()
    ctx.fill()
  }

  for (let index = 0; index < 8200; index++) {
    const x = random() * tileSize, y = random() * tileSize
    const wave = Math.sin((x * .95 - y * .43) * Math.PI * 2 / tileSize)
    const bend = .51 + .17 * wave + (random() - .50) * 1.02
    const length = 14 + random() ** .76 * 42
    const dx = Math.sin(bend) * length, dy = -Math.cos(bend) * length
    const width = .55 + random() * 1.75
    const hue = 74 + random() * 24, lightness = 18 + random() * 24 + 4 * wave
    const limitX = Math.max(0, dx + length * .13) + width
    const wrapX = x + limitX >= tileSize ? -tileSize : x + Math.min(0, dx) - width < 0 ? tileSize : 0
    const wrapY = y + dy - width < 0 ? tileSize : y + width >= tileSize ? -tileSize : 0
    drawBlade(x, y, dx, dy, width, hue, lightness)
    if (wrapX) drawBlade(x + wrapX, y, dx, dy, width, hue, lightness)
    if (wrapY) drawBlade(x, y + wrapY, dx, dy, width, hue, lightness)
    if (wrapX && wrapY) drawBlade(x + wrapX, y + wrapY, dx, dy, width, hue, lightness)
  }

  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.anisotropy = 4
  return tex
}

export function bindHomeTurf(shader: T.WebGLProgramParametersWithUniforms, turf: HomeTurf, grassHill: boolean) {
  shader.uniforms.uHomeTurf = { value: turf.color }
  shader.fragmentShader = `
    uniform sampler2D uHomeTurf;
    vec3 planetTurf(sampler2D tile, vec3 p, vec3 weights) {
      return texture2D(tile, p.zy).rgb * weights.x
        + texture2D(tile, p.xz).rgb * weights.y
        + texture2D(tile, p.xy).rgb * weights.z;
    }
  ` + shader.fragmentShader
  if (turf.relief) {
    shader.uniforms.uHomeTurfRelief = { value: turf.relief }
    shader.fragmentShader = 'uniform sampler2D uHomeTurfRelief;\n' + shader.fragmentShader
  }
  shader.fragmentShader = shader.fragmentShader.replace(
    'diffuseColor.rgb *= mix(vec3(1.0), tint, homeMask);',
    `
      diffuseColor.rgb *= mix(vec3(1.0), tint, homeMask);
      vec3 turfOrigin = normalize(uHomeSampleCenter);
      vec3 turfRight = normalize(cross(vec3(0.0, 1.0, .001), turfOrigin));
      vec3 turfForward = normalize(cross(turfOrigin, turfRight));
      vec3 turfOffset = samplePoint - uHomeSampleCenter;
      ${grassHill ? 'float turfCover = 1.0;' : `
        float grassTint = smoothstep(.035, .085, vColor.g - vColor.r)
          * smoothstep(.08, .22, vColor.g - vColor.b);
        float turfCover = max(homeMask, grassTint * (1.0 - vOceanData.y));
      `}
      vec3 weights = pow(abs(normalize(samplePoint)), vec3(6.0));
      weights /= weights.x + weights.y + weights.z;
      vec3 globalUv = samplePoint * 2.35;
      vec2 turfUv = vec2(dot(turfOffset, turfRight), dot(turfOffset, turfForward)) * 2.35;
      turfUv += .031 * sin(turfUv.yx * 3.1 + vec2(.6, 1.9));
      ${turf.relief ? `
        turfUv.y = -turfUv.y;
        vec3 turfColor = mix(planetTurf(uHomeTurf, globalUv, weights), texture2D(uHomeTurf, turfUv).rgb, homeMask);
        vec3 turfRelief = mix(planetTurf(uHomeTurfRelief, globalUv, weights), texture2D(uHomeTurfRelief, turfUv).rgb, homeMask);
        diffuseColor.rgb = mix(diffuseColor.rgb, turfColor * vec3(1.17, 1.06, .79) * (1.0 + patches * .13), turfCover);
        float turfPixel = max(length(dFdx(turfUv)), length(dFdy(turfUv))) * 1024.0;
        float resolvedFibre = 1.0 - smoothstep(1.05, 4.4, turfPixel);
        surfaceHeight = mix(surfaceHeight, (turfRelief.r - .50) * .00034 * resolvedFibre, turfCover);
      ` : `
        vec3 turfColor = mix(planetTurf(uHomeTurf, globalUv, weights), texture2D(uHomeTurf, turfUv).rgb, homeMask);
        float turfLuminance = dot(turfColor, vec3(.24, .66, .10));
        diffuseColor.rgb = mix(diffuseColor.rgb, turfColor * vec3(.89, 1.02, .61) * (1.0 + patches * .12), turfCover * .98);
        float turfPixel = max(length(dFdx(turfUv)), length(dFdy(turfUv))) * 768.0;
        surfaceHeight += homeMask * turfLuminance * .00047 * (1.0 - smoothstep(1.3, 7.0, turfPixel));
      `}
    `,
  )
  if (turf.relief) {
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, mix(.64, .94, turfRelief.g), turfCover);
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', `
      #include <aomap_fragment>
      float turfOcclusion = mix(1.0, turfRelief.b * .50 + .50, turfCover);
      reflectedLight.indirectDiffuse *= turfOcclusion;
    `)
  }
}
