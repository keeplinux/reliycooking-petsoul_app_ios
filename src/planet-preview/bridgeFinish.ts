import type { Texture, WebGLProgramParametersWithUniforms } from 'three'

export const bridgeFinishAssets = {
  bridge_oak: { file: 'bridge-oak-color.png', sha256: '7d0e9b0bb04c554730c144e40285685f7ad5dea66e8a4b0e7db83bda85280bd9' },
  bridge_walnut: { file: 'bridge-walnut-color.png', sha256: 'f3d88c592c6fef092f611922e42a61bae2884857cbeb93db700f0874d4f8e6b2' },
  bridge_sisal: { file: 'bridge-sisal-color.png', sha256: '6304700bedf7225da84729bd1e46f34540d81e9b71532d24183b92f4f3b49cc4' },
}

export function applyBridgeFinish(shader: WebGLProgramParametersWithUniforms, name: string, texture?: Texture) {
  const sisal = name === 'bridge_sisal'
  if (texture) shader.uniforms.uBridgeSwatch = { value: texture }
  shader.vertexShader = /* glsl */`
    varying vec2 vBridgeUv;
  ` + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`
    #include <begin_vertex>
    vBridgeUv = uv;
  `)
  shader.fragmentShader = /* glsl */`
    varying vec2 vBridgeUv;
    ${texture ? 'uniform sampler2D uBridgeSwatch;' : ''}
  ` + shader.fragmentShader.replace('#include <color_fragment>', /* glsl */`
    #include <color_fragment>
    vec2 uv = vBridgeUv;
    ${sisal ? /* glsl */`
      float helix = uv.y * 3.0 + uv.x * 1.26;
      float winding = cos(helix * 6.283185);
      winding *= 1.0 - smoothstep(.18, .71, fwidth(helix));
      float fiberPhase = 32.0 * uv.y + 7.0 * uv.x + .32 * sin(uv.x * 27.0);
      float fiber = sin(6.283185 * fiberPhase) * (1.0 - smoothstep(.19, .74, fwidth(fiberPhase)));
      ${texture ? /* glsl */`
        float reference = dot(texture2D(uBridgeSwatch, vec2(uv.y * 1.8 + .18 * uv.x, uv.x * .58)).rgb,
          vec3(.2126, .7152, .0722)) - .42;
      ` : 'float reference = 0.0;'}
      diffuseColor.rgb *= 1.04 + .16 * winding + .12 * fiber + reference * .37;
      float bridgeHeight = .00026 * winding + .000105 * fiber + .00016 * reference;
    ` : /* glsl */`
      float pulse = uv.y * 32.0 + .95 * sin(uv.x * 7.2 + uv.y * 8.7) + .30 * sin(uv.x * 13.2 - uv.y * 19.0);
      float grain = sin(6.283185 * pulse) * (1.0 - smoothstep(.16, .68, fwidth(pulse)));
      float finePhase = uv.y * 106.0 + .75 * sin(uv.x * 12.5 + uv.y * 7.3);
      float fine = sin(6.283185 * finePhase) * (1.0 - smoothstep(.18, .70, fwidth(finePhase)));
      ${texture ? /* glsl */`
        float reference = dot(texture2D(uBridgeSwatch, vec2(uv.x * 1.36, uv.y * 2.70)).rgb,
          vec3(.2126, .7152, .0722)) - ${name === 'bridge_walnut' ? '.24' : '.43'};
      ` : 'float reference = 0.0;'}
      diffuseColor.rgb *= .99 + .14 * grain + .087 * fine + .40 * reference;
      float bridgeHeight = .00018 * grain + .000075 * fine + .00018 * reference;
    `}
  `).replace('#include <normal_fragment_maps>', /* glsl */`
    #include <normal_fragment_maps>
    vec3 bridgeDx = dFdx(-vViewPosition);
    vec3 bridgeDy = dFdy(-vViewPosition);
    vec3 bridgeRight = cross(bridgeDy, normal);
    vec3 bridgeUp = cross(normal, bridgeDx);
    float bridgeDet = dot(bridgeDx, bridgeRight);
    vec3 bridgeSlope = dFdx(bridgeHeight) * bridgeRight + dFdy(bridgeHeight) * bridgeUp;
    normal = normalize(normal - sign(bridgeDet) * bridgeSlope / max(abs(bridgeDet), 1e-10));
  `)
  if (sisal) {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', /* glsl */`
      #include <lights_fragment_end>
      reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(.087, .074, .049);
    `)
  }
}
