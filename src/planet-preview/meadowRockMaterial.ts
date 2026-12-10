import { ClampToEdgeWrapping, MirroredRepeatWrapping, type BufferGeometry, type MeshPhysicalMaterial, type Texture } from 'three'

export const meadowRockAssets = {
  surface: {
    file: 'home-rock-surface-color.png',
    sha256: 'dcaecfd1279962e0e38ed443610416848c39ff010d41dd27d05af09efd2946ca',
  },
  stamp: {
    file: 'home-rock-review-color.png',
    sha256: 'b8a61aed2f9a18de9a6f49391158912f7a9811826462bbc8e75dbde54a05444d',
  },
}

export type MeadowRockTextures = { surface: Texture; stamp: Texture }

export function configureMeadowRockTextures(textures: MeadowRockTextures) {
  textures.surface.wrapS = textures.surface.wrapT = MirroredRepeatWrapping
  textures.stamp.wrapS = textures.stamp.wrapT = ClampToEdgeWrapping
}

export function createMeadowRockMaterial(
  original: MeshPhysicalMaterial,
  geometry: BufferGeometry,
  textures: MeadowRockTextures,
  stamped: boolean,
) {
  const material = original.clone()
  material.map = material.normalMap = material.roughnessMap = null
  material.vertexColors = false
  material.roughness = .86
  material.sheen = 0
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!
  material.customProgramCacheKey = () => stamped ? 'meadow-rock-stamped' : 'meadow-rock'
  material.onBeforeCompile = shader => {
    shader.uniforms.uRockSurface = { value: textures.surface }
    if (stamped) {
      shader.uniforms.uRockStamp = { value: textures.stamp }
      shader.uniforms.uRockBounds = { value: [bounds.min.x, bounds.min.z, bounds.max.x, bounds.max.z] }
    }
    shader.vertexShader = /* glsl */`
      varying vec3 vRockPoint;
      varying vec3 vRockNormal;
    ` + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`
      #include <begin_vertex>
      vRockPoint = position;
      vRockNormal = normal;
    `)
    shader.fragmentShader = /* glsl */`
      uniform sampler2D uRockSurface;
      ${stamped ? 'uniform sampler2D uRockStamp; uniform vec4 uRockBounds;' : ''}
      varying vec3 vRockPoint;
      varying vec3 vRockNormal;
    ` + shader.fragmentShader.replace('#include <color_fragment>', /* glsl */`
      #include <color_fragment>
      vec3 rockAxis = normalize(vRockNormal);
      vec3 rockWeight = pow(abs(rockAxis), vec3(5.0));
      rockWeight /= dot(rockWeight, vec3(1.0));
      vec3 rockPoint = vRockPoint * 10.0;
      vec3 stone = texture2D(uRockSurface, rockPoint.zy + vec2(.17, .40)).rgb * rockWeight.x
        + texture2D(uRockSurface, rockPoint.xz + vec2(.42, .16)).rgb * rockWeight.y
        + texture2D(uRockSurface, rockPoint.xy + vec2(.73, .24)).rgb * rockWeight.z;
      ${stamped ? /* glsl */`
        vec2 stampPoint = (vRockPoint.xz - uRockBounds.xy) / max(uRockBounds.zw - uRockBounds.xy, vec2(.001));
        vec2 stampBorder = smoothstep(vec2(.05), vec2(.24), min(stampPoint, 1.0 - stampPoint));
        float stampWeight = stampBorder.x * stampBorder.y * smoothstep(.56, .89, rockAxis.y);
        stone = mix(stone, texture2D(uRockStamp, stampPoint).rgb, stampWeight);
      ` : ''}
      diffuseColor.rgb *= stone * vec3(1.05, 1.14, 1.27);
      float mineralRelief = dot(stone, vec3(.2126, .7152, .0722)) * .00042;
    `).replace('#include <normal_fragment_maps>', /* glsl */`
      #include <normal_fragment_maps>
      vec3 stoneDx = dFdx(-vViewPosition);
      vec3 stoneDy = dFdy(-vViewPosition);
      vec3 stoneRight = cross(stoneDy, normal);
      vec3 stoneUp = cross(normal, stoneDx);
      float stoneDet = dot(stoneDx, stoneRight);
      vec3 stoneSlope = dFdx(mineralRelief) * stoneRight + dFdy(mineralRelief) * stoneUp;
      normal = normalize(normal - sign(stoneDet) * stoneSlope / max(abs(stoneDet), 1e-10));
    `)
  }
  return material
}
