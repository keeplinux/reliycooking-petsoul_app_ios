import type * as T from 'three'
import { bindHomeTurf, type HomeTurf } from './homeTurf'

export type HomeMaterialSample = {
  center: { value: T.Vector3 }
  toPlanet: { value: T.Matrix3 }
  turf?: HomeTurf
}

const terrain = new Set(['planet_surface', 'world_felt', 'grass_plush', 'landscape_stone', 'facility_stone', 'facility_moss'])

const stoneRelief = /* glsl */`
  float stoneHash(vec3 p) {
    p = fract(p * .3183099 + vec3(.13, .31, .57));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float stoneNoise(vec3 p) {
    vec3 a = floor(p), b = fract(p);
    b = b * b * (3.0 - 2.0 * b);
    return mix(
      mix(mix(stoneHash(a), stoneHash(a + vec3(1,0,0)), b.x),
          mix(stoneHash(a + vec3(0,1,0)), stoneHash(a + vec3(1,1,0)), b.x), b.y),
      mix(mix(stoneHash(a + vec3(0,0,1)), stoneHash(a + vec3(1,0,1)), b.x),
          mix(stoneHash(a + vec3(0,1,1)), stoneHash(a + vec3(1,1,1)), b.x), b.y), b.z);
  }

  float stoneStamp(vec2 p) {
    float heel = length((p - vec2(.015, -.28)) / vec2(.49, .33));
    float leftLobe = length((p - vec2(-.23, -.12)) / vec2(.29, .35));
    float rightLobe = length((p - vec2(.24, -.14)) / vec2(.28, .33));
    float pad = min(heel, min(leftLobe, rightLobe));
    float toes = min(
      min(length((p - vec2(-.60, .23)) / vec2(.17, .21)), length((p - vec2(-.23, .54)) / vec2(.18, .24))),
      min(length((p - vec2(.20, .56)) / vec2(.18, .23)), length((p - vec2(.57, .31)) / vec2(.17, .20)))
    );
    return min(pad, toes);
  }
`

export function applyHomeMaterial(
  material: T.MeshPhysicalMaterial,
  name: string,
  sample: HomeMaterialSample,
) {
  const fur = name === 'cat_coat'
  const leaf = name === 'foliage_flower'
  const petal = name === 'petal_felt'
  const pebble = name === 'meadow_pebble'
  if (!fur && !leaf && !petal && !pebble && !terrain.has(name)) return
  const stone = name.endsWith('_stone')
  const stamp = name === 'landscape_stone'
  const detailCoords = stamp || leaf || petal
  const ground = !fur && !leaf && !petal && !stone && !pebble
  const compile = material.onBeforeCompile
  const cacheKey = material.customProgramCacheKey()
  const turf = name === 'planet_surface' ? sample.turf : undefined
  material.customProgramCacheKey = () => cacheKey + ':home-material:' + name + (turf?.relief ? ':baked-turf' : turf ? ':turf' : '')
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    shader.uniforms.uHomeSampleCenter = sample.center
    shader.uniforms.uHomeSampleToPlanet = sample.toPlanet
    shader.vertexShader = `
      uniform vec3 uHomeSampleCenter;
      uniform mat3 uHomeSampleToPlanet;
      varying vec3 vHomeWorldPoint;
      varying vec3 vHomeMeshPoint;
      ${detailCoords ? 'attribute vec3 homeDetail; varying vec3 vHomeDetail;' : ''}
      ${stone ? 'varying float vHomeRockSeed;' : ''}
    ` + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
      vec4 homePoint = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        homePoint = instanceMatrix * homePoint;
      #endif
      vHomeWorldPoint = (modelMatrix * homePoint).xyz;
      vHomeMeshPoint = position;
      ${detailCoords ? 'vHomeDetail = homeDetail;' : ''}
      ${stone ? `
        vec3 rockAnchor = modelMatrix[3].xyz;
        #ifdef USE_INSTANCING
          rockAnchor = instanceMatrix[3].xyz;
        #endif
        vHomeRockSeed = fract(sin(dot(rockAnchor, vec3(83.1, 29.3, 47.7))) * 4312.57);
        float rockRegion = 1.0 - smoothstep(.95, 1.75, distance(uHomeSampleToPlanet * vHomeWorldPoint, uHomeSampleCenter));
        float hand = vHomeRockSeed * 6.283185;
        vec3 quarryPoint = vec3(cos(hand), .38, sin(hand));
        float shoulder = max(dot(position, quarryPoint) - .034, 0.0);
        float chip = smoothstep(.43, .94, sin(dot(position, vec3(38.0, 43.0, -31.0)) + hand));
        transformed -= rockRegion * (quarryPoint * shoulder * .67 + normal * .0045 * chip);
      ` : ''}
      #include <project_vertex>
    `)
    shader.fragmentShader = `
      uniform vec3 uHomeSampleCenter;
      uniform mat3 uHomeSampleToPlanet;
      varying vec3 vHomeWorldPoint;
      varying vec3 vHomeMeshPoint;
      ${detailCoords ? 'varying vec3 vHomeDetail;' : ''}
      ${stone ? 'varying float vHomeRockSeed;' : ''}
      float homeGrain(vec3 point) {
        float footprint = length(dFdx(point)) + length(dFdy(point));
        vec3 ripple = sin(point + 1.5 * sin(point.yzx * .71));
        return dot(ripple, ripple.yzx) * (1.0 - smoothstep(.5, 2.8, footprint)) / 3.0;
      }
      ${stone || pebble ? stoneRelief : ''}
    ` + shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 samplePoint = uHomeSampleToPlanet * vHomeWorldPoint;
      float homeMask = (1.0 - smoothstep(.95, 1.75, distance(samplePoint, uHomeSampleCenter)))
        ${name === 'planet_surface' ? '* (1.0 - vOceanData.y)' : ''};
      vec3 grainPoint = ${fur ? 'vHomeMeshPoint * vec3(680.0, 160.0, 660.0)' : stone ? 'samplePoint * 310.0' : leaf || petal ? 'vHomeMeshPoint * 1140.0' : 'samplePoint * vec3(170.0, 78.0, 146.0)'};
      float detail = homeGrain(grainPoint);
      float patches = homeGrain(samplePoint * 13.5) + .42 * homeGrain(samplePoint.zxy * 34.0);
      float surfaceHeight = homeMask * (detail * ${fur ? '.00020' : stone ? '.0010' : petal ? '.00021' : '.00065'} + ${ground ? '.00036 * patches' : '0.0'});
      vec3 tint = ${ground ? 'mix(vec3(.48, .60, .43), vec3(.75, .83, .58), smoothstep(-.45, .60, patches)) * (1.0 + detail * .20)' : 'vec3(1.0 + detail * .20)'};
      ${stone ? `
        vec3 mineralPoint = vHomeMeshPoint * 173.0 + vHomeRockSeed * 19.0;
        float strata = stoneNoise(mineralPoint * vec3(.35, 1.52, .39));
        float grain = stoneNoise(mineralPoint * 2.2);
        float chips = smoothstep(.51, .77, .64 * grain + .36 * strata);
        float mica = smoothstep(.69, .86, grain) * smoothstep(.30, .57, strata);
        float seamLine = abs(sin(mineralPoint.y * .83 - mineralPoint.x * .26 + 2.9 * strata));
        float fracture = (1.0 - smoothstep(.012, .15 + fwidth(seamLine), seamLine)) * smoothstep(.44, .69, strata);
        float paw = 0.0, pawLip = 0.0;
        ${stamp ? `
          vec2 mark = vHomeDetail.xy / vec2(.48, .52) - vec2(.07, -.05);
          float turn = vHomeRockSeed * 2.5 - .6;
          mark = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * mark;
          float edge = stoneStamp(mark) + .12 * (grain - .5);
          float top = smoothstep(.64, .84, vHomeDetail.z);
          float visibleStamp = top * step(.50, vHomeRockSeed) * (1.0 - smoothstep(.13, .28, fwidth(edge)));
          paw = (1.0 - smoothstep(.48, 1.04, edge)) * visibleStamp;
          pawLip = (1.0 - smoothstep(.04, .24, abs(edge - .96))) * visibleStamp;
        ` : ''}
        surfaceHeight += homeMask * (.0008 * strata + .00024 * mica - .0012 * chips - .0009 * fracture - .0027 * paw);
        vec3 mineral = mix(vec3(.36, .31, .23), vec3(.69, .61, .45), smoothstep(.16, .79, strata));
        vec3 stoneColor = mix(diffuseColor.rgb, mineral, .63) * (1.0 - .29 * chips - .21 * fracture - .21 * paw)
          + vec3(.15, .12, .074) * mica + vec3(.042, .033, .018) * pawLip;
        diffuseColor.rgb = mix(diffuseColor.rgb, stoneColor, homeMask);
        tint = vec3(1.0);
      ` : ''}
      ${leaf ? `
        float leafMask = step(.5, vHomeDetail.z);
        float x = vHomeDetail.x, y = abs(vHomeDetail.y);
        float rib = 1.0 - smoothstep(.018, .057 + .45 * fwidth(y), y);
        float wave = x * 4.6 - y * (.64 + y * .83) + .35;
        float pulse = abs(fract(wave) - .5);
        float branches = 1.0 - smoothstep(.018, .100 + .40 * fwidth(wave), pulse);
        float network = (rib + .65 * branches * smoothstep(.05, .18, y))
          * (1.0 - smoothstep(.72, 1.03, abs(x))) * (1.0 - smoothstep(.76, 1.04, y)) * leafMask;
        vec3 leafTint = mix(vec3(.44, .58, .23), vec3(.78, 1.03, .58), smoothstep(-.35, .68, x));
        tint *= mix(vec3(.86, .93, .73), leafTint + vec3(.61, .55, .25) * network, leafMask);
        surfaceHeight += homeMask * (.00020 * network - .00011 * y * leafMask);
      ` : ''}
      ${petal ? `
        float pollen = step(1.5, vHomeDetail.z);
        float ribPhase = vHomeDetail.y * 19.0 + .92 * sin(vHomeDetail.x * 1.7);
        float silk = sin(ribPhase) * (1.0 - smoothstep(.6, 2.4, fwidth(ribPhase)));
        float body = smoothstep(-.78, .48, abs(vHomeDetail.x));
        float pep = smoothstep(.12, .49, detail);
        vec3 petalTint = mix(vec3(.86, .78, .72), vec3(1.04, 1.01, .95), body) * (1.0 + .042 * silk - .049 * pep);
        tint *= mix(petalTint, vec3(1.0 + .28 * pep), pollen);
        surfaceHeight = homeMask * mix(.000038 * silk + .000055 * detail, .00014 * pep, pollen);
      ` : ''}
      ${pebble ? `
        vec3 stonePoint = samplePoint * 172.0;
        float moss = smoothstep(.01, .11, diffuseColor.g - diffuseColor.r);
        float cover = stoneNoise(stonePoint * .24);
        float fleck = stoneNoise(stonePoint * 2.2);
        float fiber = stoneNoise(stonePoint * .99);
        vec3 chalk = mix(vec3(.37,.31,.23), vec3(.76,.66,.48), cover);
        vec3 green = mix(vec3(.105,.12,.034), vec3(.31,.38,.114), cover);
        vec3 stoneColor = mix(chalk, green, moss) * (.80 + .26 * fleck + .15 * fiber);
        diffuseColor.rgb = mix(diffuseColor.rgb, stoneColor, homeMask * .85);
        surfaceHeight = homeMask * (.0006 * cover + .00028 * fleck + .00048 * moss * fiber);
        tint = vec3(1.0);
      ` : ''}
      diffuseColor.rgb *= mix(vec3(1.0), tint, homeMask);
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      vec3 sampleDx = dFdx(-vViewPosition);
      vec3 sampleDy = dFdy(-vViewPosition);
      vec3 sampleRight = cross(sampleDy, normal);
      vec3 sampleUp = cross(normal, sampleDx);
      float sampleDet = dot(sampleDx, sampleRight);
      vec3 sampleSlope = dFdx(surfaceHeight) * sampleRight + dFdy(surfaceHeight) * sampleUp;
      normal = normalize(normal - sign(sampleDet) * sampleSlope / max(abs(sampleDet), 1e-10));
    `)
    if (stone || leaf || petal || pebble) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, ${stone ? '.84 - .19 * mica' : pebble ? '.71 + moss * .14' : leaf ? '.72 - .14 * network' : '.91 - .09 * pep'}, homeMask);
      `)
    }
    if (turf) bindHomeTurf(shader, turf)
  }
}
