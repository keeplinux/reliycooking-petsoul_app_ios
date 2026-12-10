import * as T from 'three'
import { animateOcean } from './ocean'
import { applyHomeMaterial, type HomeMaterialSample } from './homeLook'
import { applyHomeContact, type HomeContactField } from './homeContact'
import { applyCreekSurface } from './homeWater'
import { applyHomeRiverbed } from './homeRiverbed'
import { applyTreeFinish } from './treeFinish'
import { applyBridgeFinish } from './bridgeFinish'

export type FeltTextures = { color: T.Texture; normal: T.Texture; roughness: T.Texture }
export type MotionUniforms = {
  time: { value: number }; windTime: { value: number }; waterTime: { value: number }
  windWorld: { value: T.Vector3 }; reduced: { value: number }; oceanDetail: { value: number }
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
      transformed += normalize(normal) * wave * (uMotionKind > 2.5 ? 0.29 : 1.0);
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

export function createFeltMaterials(
  textures: FeltTextures, motion: MotionUniforms, sample?: HomeMaterialSample, contact?: HomeContactField,
  materialSwatches?: ReadonlyMap<string, T.Texture>,
) {
  const cached = new Map<string, T.MeshPhysicalMaterial>()
  const depthCached = new Map<string, T.MeshDepthMaterial>()
  const attach = (shader: T.WebGLProgramParametersWithUniforms, name: string) => {
    const grass = name === 'grass_plush'
    Object.assign(shader.uniforms, {
      uWindTime: motion.windTime, uWaterTime: motion.waterTime, uReduced: motion.reduced, uWindWorld: motion.windWorld,
      uMotionKind: { value: name === 'water_flow' ? 2 : name.endsWith('_flow') ? 3 : 1 },
      uPlantHeight: { value: grass ? .075 : .52 }, uBendAmplitude: { value: grass ? .018 : .013 },
    })
    vertexMotion(shader)
  }
  const get = (name: string) => {
    const existing = cached.get(name)
    if (existing) return existing
    const water = ['water_flow','creek_flow','estuary_flow'].includes(name)
    const homeCreek = !!sample && (name === 'creek_flow' || name === 'estuary_flow')
    const homeBed = name === 'home_riverbed' || name === 'home_estuary_bed' || name === 'home_riverbank'
    const face = name === 'cat_face'
    const planetSurface = name === 'planet_surface'
    const treeCanopy = name.startsWith('foliage_tree')
    const treeMaterial = treeCanopy || name.startsWith('tree_bark')
    const mat = new T.MeshPhysicalMaterial({
      name, transparent: name === 'estuary_flow' || homeCreek || name === 'home_estuary_bed', depthWrite: name !== 'estuary_flow' && !homeCreek && name !== 'home_estuary_bed', vertexColors: name !== 'cloud_felt', color: name === 'cloud_felt' ? 0xfff4df : 0xffffff, roughness: water ? .30 : face ? .65 : .9, metalness: 0,
      sheen: homeBed ? 0 : water ? .08 : .45, sheenColor: new T.Color(name.includes('foliage') || name.includes('grass') || name.includes('ground') ? '#c8daa8' : '#f2eadc'), sheenRoughness: .9,
      map: face || water || homeBed ? null : textures.color,
      normalMap: face || homeBed ? null : textures.normal, roughnessMap: water || face || homeBed ? null : textures.roughness,
      normalScale: new T.Vector2().setScalar(water ? .14 : name === 'cloud_felt' ? .18 : (name === 'world_felt' || planetSurface) ? .28 : name === 'basalt_felt' ? .36 : name === 'polar_felt' ? .34 : name === 'facility_wood' ? .42 : .7),
      side: name === 'grass_plush' ? T.DoubleSide : T.FrontSide,
    })
    if (homeBed) {
      mat.roughness = name === 'home_riverbank' ? .87 : .76
      mat.onBeforeCompile = shader => applyHomeRiverbed(shader, motion.waterTime, name === 'home_riverbank')
      mat.customProgramCacheKey = () => name + '-v1'
    }
    if (planetSurface) {
      mat.onBeforeCompile = shader => animateOcean(shader,motion.waterTime,motion.oceanDetail)
      mat.customProgramCacheKey = () => 'planet-ocean-v1'
    }
    if (name.startsWith('molten_')) {
      mat.map = null
      mat.roughnessMap = null
      mat.roughness = .67
      mat.normalScale.setScalar(.22)
      mat.onBeforeCompile = shader => {
        shader.uniforms.uLavaTime = motion.time
        shader.vertexShader = 'varying vec3 vLavaPoint;\n' + shader.vertexShader
        shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\n vLavaPoint = position;')
        shader.fragmentShader = 'uniform float uLavaTime;\nvarying vec3 vLavaPoint;\n' + shader.fragmentShader
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', /* glsl */`
          #include <emissivemap_fragment>
          vec2 p = vLavaPoint.xz * 39.0;
          p += .19*vec2(sin(1.8*p.y + .37*uLavaTime),cos(1.35*p.x - .29*uLavaTime));
          vec2 cell = floor(p), f = fract(p);
          float nearest = 3.0, second = 3.0;
          for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++) {
            vec2 o = vec2(float(x),float(y));
            vec2 h = fract(sin(vec2(dot(cell+o,vec2(12.7,31.1)),dot(cell+o,vec2(26.9,18.3))))*4375.55);
            vec2 d = o + .21 + .58*h - f;
            float dist = dot(d,d);
            second = min(second,max(nearest,dist));
            nearest = min(nearest,dist);
          }
          float rim = 1.0-smoothstep(.01,.40,second-nearest);
          float seam = .45*rim+.55*smoothstep(.035,.42,nearest);
          float pulse = .93+.07*sin(uLavaTime*1.1 + p.x*.53 + p.y*.75);
          diffuseColor.rgb *= mix(vec3(.48,.30,.25),vec3(1.0,.98,.77),seam);
          totalEmissiveRadiance += pulse*mix(vec3(.32,.028,.006),vec3(1.42,.45,.027),seam);
        `)
      }
      mat.customProgramCacheKey = () => 'planet-molten-v1'
    }
    if (name.startsWith('foliage_') || name === 'grass_plush' || water) {
      mat.onBeforeCompile = shader => {
        attach(shader, name)
        shader.fragmentShader = 'uniform float uWaterTime;\nvarying vec2 vPreviewUv;\n' + shader.fragmentShader
        if (homeCreek) applyCreekSurface(shader)
        else if (water) {
          shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', name !== 'water_flow' ? /* glsl */`
            #include <color_fragment>
            float lateral = vPreviewUv.y*2.0-1.0;
            float along = vPreviewUv.x;
            float phase = along*54.0-uWaterTime*1.9 + lateral*lateral*1.8 + 0.46*sin(along*11.0+lateral*3.0);
            float glint = smoothstep(.82,.99,cos(phase)) * smoothstep(-.45,.68,sin(along*18.0+lateral*4.7));
            float broken = smoothstep(-.18,.82,sin(along*37.0-uWaterTime*.55+2.0*lateral));
            float foam = smoothstep(.77,.97,abs(lateral)+.055*sin(phase))*broken;
            float waterEdge = smoothstep(.08,.93,diffuseColor.a);
            diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.80,.94,.88),(.12*glint+.59*foam)*waterEdge);
          ` : /* glsl */`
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
      mat.customProgramCacheKey = () => 'planet-preview-v1-' + name + (homeCreek ? '-home-shallows' : '')
    }
    if (treeMaterial) {
      mat.map = mat.normalMap = mat.roughnessMap = null
      mat.roughness = treeCanopy ? .82 : .87
      mat.sheen = treeCanopy ? .66 : .12
      if (treeCanopy) mat.side = T.DoubleSide
      const compile = mat.onBeforeCompile
      const swatch = materialSwatches?.get(name)
      mat.onBeforeCompile = function (shader, renderer) {
        compile.call(this, shader, renderer)
        applyTreeFinish(shader, name, swatch)
      }
      mat.customProgramCacheKey = () => 'planet-tree-finish:' + name + (swatch ? ':swatch' : '')
    }
    if (name.startsWith('bridge_')) {
      mat.map = mat.normalMap = mat.roughnessMap = null
      mat.roughness = name === 'bridge_sisal' ? .91 : .62
      mat.sheen = name === 'bridge_sisal' ? .70 : .14
      const swatch = materialSwatches?.get(name)
      mat.onBeforeCompile = shader => applyBridgeFinish(shader, name, swatch)
      mat.customProgramCacheKey = () => 'planet-bridge-finish:' + name + (swatch ? ':swatch' : '')
    }
    if (sample) applyHomeMaterial(mat, name, sample)
    if (contact && planetSurface) {
      const compile = mat.onBeforeCompile
      const cacheKey = mat.customProgramCacheKey()
      mat.customProgramCacheKey = () => cacheKey + ':contact'
      mat.onBeforeCompile = function (shader, renderer) {
        compile.call(this, shader, renderer)
        applyHomeContact(shader, contact)
      }
    }
    cached.set(name, mat)
    return mat
  }
  const depth = (name: string) => {
    if (name !== 'foliage_plush' && name !== 'grass_plush' && !name.startsWith('foliage_tree')) return undefined
    let mat = depthCached.get(name)
    if (!mat) {
      mat = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: name === 'grass_plush' || name.startsWith('foliage_tree') ? T.DoubleSide : T.FrontSide })
      mat.onBeforeCompile = shader => attach(shader, name)
      mat.customProgramCacheKey = () => 'planet-preview-depth-v1-' + name
      depthCached.set(name, mat)
    }
    return mat
  }
  return { get, depth, dispose() { cached.forEach(m => m.dispose()); depthCached.forEach(m => m.dispose()) } }
}
