import * as T from 'three'

export type FeltTextures = { color: T.Texture; normal: T.Texture; roughness: T.Texture }
export type MotionUniforms = {
  time: { value: number }; windTime: { value: number }; waterTime: { value: number }
  windWorld: { value: T.Vector3 }; reduced: { value: number }
}

const vertexHeader = /* glsl */`
uniform float uWindTime;
uniform float uWaterTime;
uniform float uReduced;
uniform vec3 uWindWorld;
uniform float uMotionKind;
uniform float uPlantHeight;
uniform float uBendAmplitude;
varying vec2 vPreviewUv;
vec2 previewWind() {
  mat4 basis = modelMatrix;
  #ifdef USE_INSTANCING
    basis = modelMatrix * instanceMatrix;
  #endif
  vec3 xAxis = normalize(basis[0].xyz);
  vec3 zAxis = normalize(basis[2].xyz);
  return vec2(dot(uWindWorld, xAxis), dot(uWindWorld, zAxis));
}
float previewGust() {
  vec3 root = vec3(0.0);
  #ifdef USE_INSTANCING
    root = instanceMatrix[3].xyz;
  #endif
  return sin(uWindTime * 1.6 + dot(root, vec3(2.1, 0.7, 1.4))) * 0.65
       + sin(uWindTime * 2.4 + dot(root, vec3(1.1, 2.5, 0.3))) * 0.35;
}
`

function vertexMotion(shader: T.WebGLProgramParametersWithUniforms) {
  shader.vertexShader = vertexHeader + shader.vertexShader
  shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`
    #include <begin_vertex>
    vPreviewUv = uv;
    if (uMotionKind < 1.5) {
      float h = clamp(position.y / uPlantHeight, 0.0, 1.0);
      vec2 bend = previewWind() * previewGust() * uBendAmplitude * h * h * (1.0-uReduced);
      transformed.xz += bend;
    } else {
      float wave = sin(uv.x * 14.0 - uWaterTime * 2.0) * 0.006
                 + sin(uv.x * 23.0 + uv.y * 3.6 - uWaterTime * 1.4) * 0.003;
      transformed += normalize(normal) * wave;
    }
  `)
  if (shader.vertexShader.includes('#include <beginnormal_vertex>')) {
    shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', /* glsl */`
      #include <beginnormal_vertex>
      if (uMotionKind < 1.5) {
        float h = clamp(position.y / uPlantHeight, 0.0, 1.0);
        float slope = position.y < uPlantHeight ? 2.0*h/uPlantHeight : 0.0;
        vec2 derivative = previewWind() * previewGust() * uBendAmplitude * slope * (1.0-uReduced);
        objectNormal.y -= dot(derivative, objectNormal.xz);
        objectNormal = normalize(objectNormal);
      }
    `)
  }
}

export function createFeltMaterials(textures: FeltTextures, motion: MotionUniforms) {
  const cached = new Map<string, T.MeshPhysicalMaterial>()
  const depthCached = new Map<string, T.MeshDepthMaterial>()
  const attach = (shader: T.WebGLProgramParametersWithUniforms, name: string) => {
    const grass = name === 'grass_plush'
    Object.assign(shader.uniforms, {
      uWindTime: motion.windTime, uWaterTime: motion.waterTime, uReduced: motion.reduced, uWindWorld: motion.windWorld,
      uMotionKind: { value: name === 'water_flow' ? 2 : 1 },
      uPlantHeight: { value: grass ? .075 : .52 }, uBendAmplitude: { value: grass ? .018 : .013 },
    })
    vertexMotion(shader)
  }
  const get = (name: string) => {
    const existing = cached.get(name)
    if (existing) return existing
    const water = name === 'water_flow'
    const face = name === 'cat_face'
    const mat = new T.MeshPhysicalMaterial({
      name, vertexColors: true, color: 0xffffff, roughness: water ? .30 : face ? .65 : .9, metalness: 0,
      sheen: water ? .08 : .45, sheenColor: new T.Color(name.includes('foliage') || name.includes('grass') || name.includes('ground') ? '#c8daa8' : '#f2eadc'), sheenRoughness: .9,
      map: face || water ? null : textures.color,
      normalMap: face ? null : textures.normal, roughnessMap: water || face ? null : textures.roughness,
      normalScale: new T.Vector2(water ? .14 : .7, water ? .14 : .7),
      side: name === 'grass_plush' ? T.DoubleSide : T.FrontSide,
    })
    if (name.startsWith('foliage_') || name === 'grass_plush' || water) {
      mat.onBeforeCompile = shader => {
        attach(shader, name)
        shader.fragmentShader = 'uniform float uWaterTime;\nvarying vec2 vPreviewUv;\n' + shader.fragmentShader
        if (water) {
          shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', /* glsl */`
            #include <color_fragment>
            float edge = abs(vPreviewUv.y-.5)*2.0;
            float net = 1.0-smoothstep(.035,.16,abs(sin(vPreviewUv.x*49.0-uWaterTime*.65)*sin(vPreviewUv.y*31.0+sin(vPreviewUv.x*17.0))));
            float foam = smoothstep(.64,.99,edge)*net*.77;
            float shimmer = .97 + .035*sin(vPreviewUv.x*29.0-uWaterTime*1.9+vPreviewUv.y*9.0);
            diffuseColor.rgb = mix(diffuseColor.rgb*shimmer,vec3(.97,.98,.91),foam);
          `)
          shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', /* glsl */`
            #include <normal_fragment_maps>
            vec3 waveNormal=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
            if(dot(waveNormal,normal)<0.0)waveNormal=-waveNormal;
            normal=normalize(mix(normal,waveNormal,.65));
          `)
        }
      }
      mat.customProgramCacheKey = () => 'planet-preview-v1-' + name
    }
    cached.set(name, mat)
    return mat
  }
  const depth = (name: string) => {
    if (name !== 'foliage_plush' && name !== 'grass_plush') return undefined
    let mat = depthCached.get(name)
    if (!mat) {
      mat = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: name === 'grass_plush' ? T.DoubleSide : T.FrontSide })
      mat.onBeforeCompile = shader => attach(shader, name)
      mat.customProgramCacheKey = () => 'planet-preview-depth-v1-' + name
      depthCached.set(name, mat)
    }
    return mat
  }
  return { get, depth, dispose() { cached.forEach(m => m.dispose()); depthCached.forEach(m => m.dispose()) } }
}
