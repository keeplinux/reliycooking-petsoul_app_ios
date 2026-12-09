import * as T from 'three'

export function createHomeFountainFinish(original: T.MeshStandardMaterial, name: string) {
  const shell = name.startsWith('Eared_upper_shell') || name.startsWith('Housing_and_drinking_recess')
  const tray = name.startsWith('Drinking_tray') || name.startsWith('Tray_drainage')
  const trim = name.startsWith('Blush_drinking_recess_trim')
  if (!shell && !tray && !trim) return original

  const material = new T.MeshPhysicalMaterial({
    name: original.name, side: original.side, color: original.color, map: original.map,
    normalMap: original.normalMap, normalScale: original.normalScale, emissive: original.emissive,
    emissiveIntensity: original.emissiveIntensity, emissiveMap: original.emissiveMap,
    vertexColors: original.vertexColors, aoMap: original.aoMap, aoMapIntensity: original.aoMapIntensity,
    metalness: trim ? .57 : tray ? .23 : .07, roughness: trim ? .34 : tray ? .26 : .43,
    clearcoat: tray ? .27 : .33, clearcoatRoughness: tray ? .23 : .38,
  })
  if (shell) material.color.multiply(new T.Color().setRGB(.83, .92, 1.03))
  material.customProgramCacheKey = () => 'home-fountain-finish'
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vHousingPoint;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vHousingPoint = position;')
    shader.fragmentShader = 'varying vec3 vHousingPoint;\n' + shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      vec3 moldPoint = vHousingPoint * 628.0;
      vec3 stipple = sin(moldPoint + 1.45 * sin(moldPoint.yzx * .74));
      float housingDetail = dot(stipple, stipple.yzx) / 3.0;
      housingDetail *= (1.0 - smoothstep(.7, 3.0, length(fwidth(moldPoint))));
      roughnessFactor = clamp(roughnessFactor + housingDetail * .065, .1, .95);
      diffuseColor.rgb *= 1.0 + housingDetail * .045;
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      vec3 housingDx = dFdx(-vViewPosition);
      vec3 housingDy = dFdy(-vViewPosition);
      vec3 housingRight = cross(housingDy, normal);
      vec3 housingUp = cross(normal, housingDx);
      float housingDet = dot(housingDx, housingRight);
      vec3 housingSlope = dFdx(housingDetail) * housingRight + dFdy(housingDetail) * housingUp;
      normal = normalize(normal - .000075 * sign(housingDet) * housingSlope / max(abs(housingDet), 1e-9));
    `)
  }
  return material
}
