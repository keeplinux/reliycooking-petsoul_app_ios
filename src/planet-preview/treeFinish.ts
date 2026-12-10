import type { Texture, WebGLProgramParametersWithUniforms } from 'three'

export const treeFoliageAssets = {
  foliage_tree_oak: { file: 'tree-oak-foliage-color.png', sha256: 'abdf78e3646848b485fb2680abc23603a6ee26b5d29f6919fada7cc245788128' },
  foliage_tree_birch: { file: 'tree-birch-foliage-color.png', sha256: '825c657d5a93a5aecd18210669436777aded76124e43db933285233ffed647e4' },
  foliage_tree_camphor: { file: 'tree-camphor-foliage-color.png', sha256: '7a6a01b4276f7be062606b57c0b35375a694e05509d917a9dae76ec8b42a4bec' },
  foliage_tree_palm: { file: 'tree-palm-foliage-color.png', sha256: 'a9f79cbbd83360a4eb603d34ad901d051db0abf8a64f555d223f8cbe83421771' },
}

export function applyTreeFinish(shader: WebGLProgramParametersWithUniforms, name: string, swatch?: Texture) {
  const foliage = name.startsWith('foliage_tree')
  const oak = name === 'foliage_tree_oak'
  const birch = name === 'tree_bark_birch'
  const palm = name.endsWith('_palm')
  if (swatch) shader.uniforms.uTreeFoliage = { value: swatch }
  shader.vertexShader = /* glsl */`
    varying vec3 vTreePoint;
    varying vec2 vTreeUv;
    ${swatch ? 'varying vec3 vTreeNormal;' : ''}
  ` + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`
    #include <begin_vertex>
    vTreePoint = position;
    vTreeUv = uv;
    ${swatch ? 'vTreeNormal = normal;' : ''}
  `)
  shader.fragmentShader = /* glsl */`
    varying vec3 vTreePoint;
    varying vec2 vTreeUv;
    ${swatch ? 'varying vec3 vTreeNormal; uniform sampler2D uTreeFoliage;' : ''}
    float treeFiber(vec3 point, vec3 rate) {
      vec3 p = point * rate;
      float footprint = max(length(dFdx(p)), length(dFdy(p)));
      vec3 fibre = sin(p + 1.45 * sin(p.yzx * .61) + .48 * cos(p.zxy * 1.78));
      return dot(fibre, fibre.yzx) * (1.0 - smoothstep(.60, 3.2, footprint)) / 3.0;
    }
  ` + shader.fragmentShader.replace('#include <color_fragment>', /* glsl */`
    #include <color_fragment>
    vec3 treePoint = vTreePoint;
    ${foliage ? /* glsl */`
      float fleck = treeFiber(treePoint, vec3(350.0, 510.0, 430.0));
      float fibre = treeFiber(treePoint.zyx, vec3(1030.0, 770.0, 1140.0));
      float pockets = treeFiber(treePoint.xzy, vec3(142.0, 159.0, 128.0));
      float plush = treeFiber(treePoint + .0014 * sin(treePoint.yzx * 760.0), vec3(1210.0, 1260.0, 1330.0));
      ${palm ? /* glsl */`
        float ribAxis = abs(vTreeUv.x - .5);
        float rib = 1.0 - smoothstep(.012, .064, ribAxis);
        float folds = sin((vTreeUv.y - ribAxis * .27) * 112.0);
        float veins = folds * (1.0 - smoothstep(.055, .19, fwidth(vTreeUv.y)));
      ` : 'float rib = 0.0; float veins = 0.0;'}
      ${swatch ? /* glsl */`
        vec3 treeWeights = pow(abs(normalize(vTreeNormal)), vec3(4.0));
        treeWeights /= dot(treeWeights, vec3(1.0));
        vec3 swatchPoint = treePoint * 23.0;
        vec3 leafSwatch = texture2D(uTreeFoliage, swatchPoint.yz).rgb * treeWeights.x
          + texture2D(uTreeFoliage, swatchPoint.xz).rgb * treeWeights.y
          + texture2D(uTreeFoliage, swatchPoint.xy).rgb * treeWeights.z;
        float referenceDetail = clamp((dot(leafSwatch, vec3(.2126, .7152, .0722)) - .39) * 1.75, -.47, .47);
      ` : 'float referenceDetail = 0.0;'}
      diffuseColor.rgb *= (1.09 + .17 * fleck + .19 * pockets + .16 * fibre + .26 * plush + .17 * rib + .05 * veins
        + .45 * referenceDetail);
      float treeHeight = ${oak ? '.00046' : '.00059'} * fleck + .00042 * pockets + .00022 * fibre
        + .00034 * plush + .00033 * rib + .00014 * veins + .00064 * referenceDetail;
    ` : /* glsl */`
      float grooves = treeFiber(treePoint, vec3(698.0, 49.0, 729.0));
      float cracks = treeFiber(treePoint.zxy, vec3(333.0, 417.0, 31.0));
      float grain = treeFiber(treePoint, vec3(1280.0, 155.0, 1170.0));
      ${birch ? /* glsl */`
        float scar = pow(max(0.0, sin(treePoint.y * 196.0 + 1.5 * cracks)), 8.0)
          * smoothstep(.08, .51, treeFiber(treePoint, vec3(70.0, 83.0, 61.0)));
        diffuseColor.rgb *= mix(vec3(1.05, 1.02, .96), vec3(.12, .10, .073), scar);
      ` : ''}
      ${palm ? /* glsl */`
        float sockets = abs(sin((vTreeUv.y + .007 * cracks) * 22.0));
        float seams = 1.0 - smoothstep(.05, .32 + fwidth(sockets), sockets);
      ` : 'float seams = 0.0;'}
      diffuseColor.rgb *= .99 + .30 * grooves + .20 * cracks + .13 * grain - .39 * seams;
      float treeHeight = .00105 * grooves + .00081 * cracks + .00031 * grain - .00088 * seams;
    `}
  `).replace('#include <normal_fragment_maps>', /* glsl */`
    #include <normal_fragment_maps>
    vec3 treeDx = dFdx(-vViewPosition);
    vec3 treeDy = dFdy(-vViewPosition);
    vec3 treeRight = cross(treeDy, normal);
    vec3 treeUp = cross(normal, treeDx);
    float treeDet = dot(treeDx, treeRight);
    vec3 treeSlope = dFdx(treeHeight) * treeRight + dFdy(treeHeight) * treeUp;
    normal = normalize(normal - sign(treeDet) * treeSlope / max(abs(treeDet), 1e-10));
  `)
  if (foliage) {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', /* glsl */`
      #include <lights_fragment_end>
      reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(.11, .12, .056) * (.60 + .40 * (1.0 - abs(normal.z)));
    `)
  }
}
