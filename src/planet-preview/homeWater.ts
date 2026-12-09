import type { WebGLProgramParametersWithUniforms } from 'three'

export function applyCreekSurface(shader: WebGLProgramParametersWithUniforms) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
    #include <color_fragment>
    float bankDistance = min(vPreviewUv.y, 1.0 - vPreviewUv.y);
    float poolDepth = smoothstep(.025, .46, bankDistance);
    vec2 flow = vPreviewUv * vec2(129.0, 45.0) - vec2(2.8, .58) * uWaterTime;
    float rippleA = sin(flow.x + .59 * flow.y + 1.5 * sin(flow.y * .37));
    float rippleB = sin(-.52 * flow.x + .87 * flow.y + 1.4 * cos(flow.x * .23) + .83 * uWaterTime);
    float rippleC = sin(.31 * flow.x + 1.81 * flow.y - 1.1 * uWaterTime);
    float network = rippleA + .72 * rippleB + .30 * rippleC;
    float wavePixel = max(.008, fwidth(network) * .65);
    float lacing = 1.0 - smoothstep(.018, .13 + wavePixel, abs(network));
    float waveDetail = 1.0 - smoothstep(.38, 1.2, wavePixel);
    float caustic = lacing * waveDetail * mix(.8, .36, poolDepth);
    vec3 shallowTint = vec3(.128, .236, .224);
    vec3 deepTint = vec3(.045, .202, .236);
    diffuseColor.rgb = mix(shallowTint, deepTint, poolDepth) * (1.0 + .04 * network);
    diffuseColor.rgb += vec3(.24, .16, .074) * caustic;
  `)
  shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
    #include <roughnessmap_fragment>
    roughnessFactor = .138 + .087 * smoothstep(-.8, 1.1, network);
  `)
  shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
    #include <normal_fragment_maps>
    float waterBump = .00036 * waveDetail * (rippleA + .55 * rippleB + .32 * rippleC);
    vec3 waterDx = dFdx(-vViewPosition);
    vec3 waterDy = dFdy(-vViewPosition);
    vec3 waterRight = cross(waterDy, normal);
    vec3 waterUp = cross(normal, waterDx);
    float waterDet = dot(waterDx, waterRight);
    vec3 waterSlope = dFdx(waterBump) * waterRight + dFdy(waterBump) * waterUp;
    normal = normalize(normal - sign(waterDet) * waterSlope / max(abs(waterDet), 1e-9));
  `)
  shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
    float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
    float fresnel = .0204 + .9796 * pow(1.0 - facing, 5.0);
    float baseOpacity = mix(.135, .325, poolDepth) * smoothstep(-.025, .055, bankDistance);
    float sparkle = clamp(dot(totalSpecular, vec3(.2126, .7152, .0722)), 0.0, 1.0);
    float sunlight = smoothstep(.018, .175, dot(reflectedLight.directDiffuse, vec3(.2126, .7152, .0722)));
    float rippleGlint = smoothstep(.924, .993, rippleA) * smoothstep(.36, .88, rippleB)
      * waveDetail * sunlight * (.42 + .58 * fresnel);
    // Keep the modeled bed sharply visible and let reflections build toward grazing views.
    diffuseColor.a *= clamp(baseOpacity + .60 * fresnel + .26 * sparkle + .29 * rippleGlint, .035, .71);
    outgoingLight += totalSpecular * (1.15 - .68 * fresnel);
    outgoingLight += vec3(.98, .79, .49) * rippleGlint;
    #include <opaque_fragment>
  `)
}
