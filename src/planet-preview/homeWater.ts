import type { WebGLProgramParametersWithUniforms } from 'three'

export function applyCreekSurface(shader: WebGLProgramParametersWithUniforms) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
    #include <color_fragment>
    vec2 waterUV = vPreviewUv * vec2(1.0, .43);
    float poolDepth = smoothstep(.0, .28, min(vPreviewUv.y, 1.0 - vPreviewUv.y));
    vec2 flow = waterUV * vec2(86.0, 102.0) - vec2(1.78, .27) * uWaterTime;
    float rippleA = sin(flow.x + .59 * flow.y + 1.5 * sin(flow.y * .37));
    float rippleB = sin(-.52 * flow.x + .87 * flow.y + 1.4 * cos(flow.x * .23) + .83 * uWaterTime);
    float rippleC = sin(.31 * flow.x + 1.81 * flow.y - 1.1 * uWaterTime);
    float network = rippleA + .72 * rippleB + .30 * rippleC;
    float antiAlias = max(.015, fwidth(network) * .8);
    float caustic = 1.0 - smoothstep(.03, .16 + antiAlias, abs(network));
    float shallowLight = (1.0 - poolDepth) * (.32 + .68 * smoothstep(-.85, .68, rippleC));
    vec3 shallowTint = vec3(.164, .255, .216);
    vec3 deepTint = diffuseColor.rgb * vec3(.32, .64, .67);
    diffuseColor.rgb = mix(shallowTint, deepTint, poolDepth) * (1.0 + .05 * network);
    diffuseColor.rgb += vec3(.31, .23, .10) * caustic * shallowLight * .39;
    diffuseColor.a *= mix(.56, .96, poolDepth);
  `)
  shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
    #include <roughnessmap_fragment>
    roughnessFactor = .15 + .12 * smoothstep(-.8, 1.1, network);
  `)
  shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
    #include <normal_fragment_maps>
    float waterBump = .00046 * (rippleA + .55 * rippleB + .32 * rippleC);
    vec3 waterDx = dFdx(-vViewPosition);
    vec3 waterDy = dFdy(-vViewPosition);
    vec3 waterRight = cross(waterDy, normal);
    vec3 waterUp = cross(normal, waterDx);
    float waterDet = dot(waterDx, waterRight);
    vec3 waterSlope = dFdx(waterBump) * waterRight + dFdy(waterBump) * waterUp;
    normal = normalize(normal - sign(waterDet) * waterSlope / max(abs(waterDet), 1e-9));
  `)
}
