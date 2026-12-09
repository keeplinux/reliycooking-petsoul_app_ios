import type { WebGLProgramParametersWithUniforms } from 'three'

export function applyHomeRiverbed(shader: WebGLProgramParametersWithUniforms, time: { value: number }, bank: boolean) {
  shader.uniforms.uBedTime = time
  shader.vertexShader = 'varying vec2 vBedUv;\n' + shader.vertexShader
  shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vBedUv = uv;')
  shader.fragmentShader = `
    uniform float uBedTime;
    varying vec2 vBedUv;
    vec2 gravelHash(vec2 p) {
      vec3 v = fract(p.xyx * vec3(.1031,.11369,.13787));
      v += dot(v,v.yzx + 19.19);
      return fract((v.xx+v.yz)*v.zy);
    }
    float bedGrain(vec2 p) {
      vec2 waves = sin(p + 1.75 * cos(p.yx * vec2(.77, .94)));
      return .5 + .5 * waves.x * waves.y * (1.0 - smoothstep(1.2, 4.2, length(fwidth(p))));
    }
  ` + shader.fragmentShader
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
    #include <color_fragment>
    vec2 bed = vec2(vBedUv.x, vBedUv.y * ${bank ? '.055' : '.32'});
    float broad = bedGrain(bed * 47.0);
    float sediment = .75 + .17 * bedGrain(bed * 703.0) + .16 * bedGrain(bed.yx * 186.0);
    vec3 sand = mix(vec3(.26, .183, .10), vec3(.50, .405, .27), broad) * sediment;
    ${bank ? `
      float wetBank = 1.0 - smoothstep(.02, .48, vBedUv.y);
      float bankGrass = smoothstep(.07, .63, vBedUv.y + (broad - .5) * .38);
      vec3 bankEarth = sand * mix(vec3(.81, .91, .75), vec3(.49, .65, .54), wetBank);
      diffuseColor.rgb = mix(bankEarth, diffuseColor.rgb * (.78 + .27 * broad), bankGrass);
    ` : `
      float channel = smoothstep(.03, .44, min(vBedUv.y, 1.0 - vBedUv.y));
      vec3 slate = mix(vec3(.145, .213, .187), vec3(.29, .34, .27), broad) * sediment;
      diffuseColor.rgb = mix(sand * vec3(.76, .94, 1.04), slate, .32 + .68 * channel);
      // Rounded pea gravel fills gaps between the larger instanced cobbles.
      vec2 gravel = bed * vec2(476.0, 527.0);
      vec2 tile = floor(gravel), local = fract(gravel);
      float nearest = 4.0, nextNearest = 4.0, mineral = .5;
      for (int y=-1; y<=1; ++y) for (int x=-1; x<=1; ++x) {
        vec2 cell = vec2(float(x),float(y));
        vec2 jitter = gravelHash(tile+cell);
        vec2 d = cell + .16 + .68*jitter - local;
        float dist = dot(d,d);
        if (dist < nearest) {
          nextNearest = nearest;
          nearest = dist;
          mineral = jitter.x;
        } else nextNearest = min(nextNearest,dist);
      }
      float relief = smoothstep(.008,.19,nextNearest-nearest);
      float resolved = 1.0-smoothstep(.35,1.25,length(fwidth(gravel)));
      vec3 gravelHue = mix(vec3(.68,.76,.82),vec3(1.32,1.17,.91),mineral);
      diffuseColor.rgb *= mix(vec3(1.0),gravelHue * (.68+.44*relief),resolved*.82);
      vec2 flowing = bed * vec2(78.0, 89.0) - vec2(1.2, -.68) * uBedTime;
      float lens = cos(flowing.x + .59 * flowing.y + 1.52 * sin(flowing.y * .73))
        + cos(flowing.y - .66 * flowing.x + 1.47 * cos(flowing.x * .41));
      float creekFocus = (1.0 - smoothstep(.024, .13 + .55 * fwidth(lens), abs(lens))) * mix(.91, .39, channel);
    `}
  `)
  if (bank) {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      float bankRelief = .00061 * sediment + .0005 * broad;
      vec3 bankDx = dFdx(-vViewPosition), bankDy = dFdy(-vViewPosition);
      vec3 bankRight = cross(bankDy, normal), bankUp = cross(normal, bankDx);
      float bankDet = dot(bankDx, bankRight);
      vec3 bankSlope = dFdx(bankRelief) * bankRight + dFdy(bankRelief) * bankUp;
      normal = normalize(normal - sign(bankDet) * bankSlope / max(abs(bankDet), 1e-9));
    `)
  }
  if (!bank) {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      reflectedLight.directDiffuse *= vec3(1.0) + vec3(.87, .67, .39) * creekFocus;
    `)
  }
}
