import type { WebGLProgramParametersWithUniforms } from 'three'

const waveField = /* glsl */`
vec2 oceanPhases(vec3 direction, float time) {
  float a = dot(direction, vec3(.76,.30,-.57)) * 53.0
          + 2.1*sin(dot(direction, vec3(-.48,.81,.33))*8.0) - time*.89;
  float b = dot(direction, vec3(-.35,.36,.86)) * 86.0
          + 1.4*sin(dot(direction, vec3(.48,-.15,.86))*11.0) - time*1.34;
  return vec2(a,b);
}
`

export function animateOcean(shader: WebGLProgramParametersWithUniforms,
  waterTime: { value: number }, detail: { value: number }) {
  shader.uniforms.uOceanTime = waterTime
  shader.uniforms.uOceanDetail = detail
  shader.vertexShader = /* glsl */`
    uniform float uOceanTime;
    attribute vec3 _oceandata;
    varying vec3 vOceanDirection;
    varying vec3 vOceanData;
    ${waveField}
  ` + shader.vertexShader
  shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`
    #include <begin_vertex>
    vOceanDirection = normalize(position);
    vOceanData = _oceandata;
    vec2 phases = oceanPhases(vOceanDirection, uOceanTime);
    float swell = .0028*sin(phases.x) + .0016*sin(phases.y);
    float support = smoothstep(.031,.127,_oceandata.x) * _oceandata.y * _oceandata.z;
    transformed += vOceanDirection * (support * swell);
  `)
  shader.fragmentShader = /* glsl */`
    uniform float uOceanTime;
    uniform float uOceanDetail;
    varying vec3 vOceanDirection;
    varying vec3 vOceanData;
    ${waveField}
  ` + shader.fragmentShader
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', /* glsl */`
    #include <color_fragment>
    vec3 direction = normalize(vOceanDirection);
    vec2 phases = oceanPhases(direction, uOceanTime);
    float shoreline = vOceanData.x, wet = vOceanData.y, outlet = vOceanData.z;
    float broad = sin(phases.x) + .46*sin(phases.y);
    float texturePhase = dot(direction,vec3(.30,-.92,.28))*121.0 + phases.y*.41;
    float interweave = sin(texturePhase + 1.8*sin(phases.x));
    float drift = dot(direction,vec3(.45,.81,-.36))*37.0;
    float curled = phases.x + 1.2*sin(phases.y*.42) + 1.5*sin(drift);
    float swellLip = smoothstep(.74,.99,sin(curled));
    float scattered = smoothstep(.11,.82,.46*sin(drift*1.77+1.1*sin(phases.y))
      + .54*sin(dot(direction,vec3(-.77,.15,.60))*53.0+1.25*sin(drift)));
    float cap = swellLip * scattered * smoothstep(.059,.16,shoreline);
    float windbreak = sin(drift*.68) + .44*sin(phases.y*.39);
    float cycle = fract(uOceanTime*.21 + .34 + .18*windbreak);
    float front = mix(.108,.026,cycle);
    float runup = smoothstep(0.0,.22,cycle) * (1.0-smoothstep(.68,1.0,cycle));
    float blur = max(.007, fwidth(shoreline)*1.4);
    float ribbon = 1.0-smoothstep(.003,blur+.009,abs(shoreline-front));
    float fingers = .46*sin(drift*2.52+phases.y*.71) + .54*sin(texturePhase*1.13);
    float gaps = smoothstep(-.30,.60,fingers);
    float wash = 1.0-smoothstep(.002,.017,abs(shoreline-front-.023));
    float shallow = smoothstep(.013,.026,shoreline) * (1.0-smoothstep(.099,.147,shoreline));
    float foam = (ribbon*gaps + wash*.24*uOceanDetail) * runup * shallow;
    float crest = (cap*.195*outlet + foam*.57*smoothstep(.40,.94,outlet)) * wet;
    vec3 sea = diffuseColor.rgb * (1.0 + (.10*broad+.028*interweave*uOceanDetail) * wet);
    diffuseColor.rgb = mix(sea,vec3(.81,.93,.93),crest);
  `)
  shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', /* glsl */`
    #include <roughnessmap_fragment>
    roughnessFactor = mix(roughnessFactor,.53,wet);
  `)
  shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', /* glsl */`
    #include <normal_fragment_maps>
    float waterRelief = (.0021*broad + .0004*interweave*uOceanDetail) * wet * outlet;
    vec3 dSeaX = dFdx(-vViewPosition), dSeaY = dFdy(-vViewPosition);
    vec3 nx = cross(dSeaY, normal), ny = cross(normal, dSeaX);
    float basis = dot(dSeaX,nx);
    vec3 gradient = sign(basis)*(dFdx(waterRelief)*nx + dFdy(waterRelief)*ny);
    normal = normalize(max(abs(basis),1e-7)*normal - gradient);
  `)
}
