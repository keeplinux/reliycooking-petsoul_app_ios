import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { MotionUniforms } from './materials'

const level = .306

// 熔壳的亮边随热流移动。流槽使用沿山坡展开的坐标，湖面和气泡共用局部空间。
export function molten(motion: MotionUniforms, stream = false) {
  const material = new T.MeshBasicMaterial({ side: T.DoubleSide, toneMapped: false })
  material.customProgramCacheKey = () => 'lava-' + stream
  material.onBeforeCompile = shader => {
    shader.uniforms.boilTime = motion.time
    shader.vertexShader = 'varying vec3 magmaPoint;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      magmaPoint = ${stream ? 'vec3(uv.x,0.,uv.y)' : 'position'};
    `)
    shader.fragmentShader = `uniform float boilTime;
      varying vec3 magmaPoint;
      float lavaHash(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031,.11369,.13787));
        q += dot(q, q.yzx + 19.19);
        return fract((q.x + q.y) * q.z);
      }
      float lavaNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.-2.*f);
        return mix(mix(lavaHash(i),lavaHash(i+vec2(1,0)),f.x),
          mix(lavaHash(i+vec2(0,1)),lavaHash(i+1.),f.x),f.y);
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      float t = boilTime;
      vec2 p = ${stream ? 'magmaPoint.xz * vec2(3.8,8.) - vec2(0.,t*2.6)' : '(magmaPoint.xz + .55*magmaPoint.y) * 21.'};
      p += vec2(lavaNoise(p*.85+t*.45),lavaNoise(p*.6-t*.33))*.85;
      float n = lavaNoise(p)*.64 + lavaNoise(p*2.5-t*.32)*.24 + lavaNoise(p*6.)*.12;
      float fault = abs(n-.49);
      float heat = exp(-fault*19.);
      float core = ${stream ? '1.-abs(magmaPoint.x*2.-1.)' : '.0'};
      vec3 crust = mix(vec3(.22,.008,.002),vec3(1.,.075,.001),smoothstep(.13,.64,n));
      diffuseColor.rgb = crust + vec3(1.,.46,.006)*heat + vec3(.4,.51,.09)*pow(heat,5.)
        + core*vec3(1.1,.36,.002);
    `)
  }
  return material
}

function plume(root: T.Group, motion: MotionUniforms) {
  // 每团烟都有独立的体积和淡出阶段，从火山口后沿向上卷动。
  const lobes = Array.from({ length: 8 }, (_, k) => {
    const g = new T.IcosahedronGeometry(k ? .61 + .17 * Math.sin(k*14) : .95, 2)
    const p = g.attributes.position
    for (let j = 0; j < p.count; j++) {
      const x = p.getX(j), y = p.getY(j), z = p.getZ(j)
      const s = 1 + .07 * Math.sin(x*8 + k)*Math.sin(y*10)*Math.cos(z*9)
      p.setXYZ(j, x*s, y*s, z*s)
    }
    if (k) g.translate(.71*Math.cos(k*2.4), .58*Math.sin(k*4), .71*Math.sin(k*2.4))
    return g
  })
  const geometry = mergeGeometries(lobes)
  const puffs = Array.from({ length: 12 }, (_, i) => {
    const material = new T.MeshLambertMaterial({ transparent: true, depthWrite: false })
    material.onBeforeCompile = shader => {
      shader.uniforms.smokeTime = motion.time
      shader.vertexShader = 'varying vec3 puffLocal;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        puffLocal = position;
      `)
      shader.fragmentShader = `varying vec3 puffLocal;
        uniform float smokeTime;
        float curl(vec3 p) {
          return sin(p.x+cos(p.z))*cos(p.y+sin(p.x))*sin(p.z+sin(p.y));
        }
      ` + shader.fragmentShader.replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        vec3 q = puffLocal*5. + vec3(0.,-smokeTime*.63,smokeTime*.28);
        float billow = curl(q) + .58*curl(q*2.5) + .27*curl(q*5.4);
        float edge = abs(dot(normal,normalize(vViewPosition)));
        diffuseColor.a *= smoothstep(.05, .95, edge*.9+billow*.4)*.81;
        diffuseColor.rgb *= .93 + .44*billow;
      `)
    }
    const puff = new T.Mesh(geometry, material)
    puff.raycast = () => {}
    puff.rotation.y = i*2.4
    root.add(puff)
    return puff
  })
  const ash = new T.Color('#746c69'), ember = new T.Color('#ff590a')
  return (time: number) => {
    puffs.forEach((puff, i) => {
      const age = (time*.235 + (i+.35)/puffs.length) % 1
      const swirl = age*13 + i*1.75
      puff.position.set(-.018 + .31*age**1.45 + .028*Math.sin(swirl), level+.014+.54*age, -.116+.035*Math.cos(swirl))
      puff.scale.setScalar((.035+.106*age)*(.92+.14*Math.cos(swirl)))
      puff.rotation.z = age*2 + i
      puff.material.opacity = .96*T.MathUtils.smoothstep(age, 0, .1)*(1-T.MathUtils.smoothstep(age,.64,1))
      puff.material.color.copy(ash).multiplyScalar(.82+.42*age)
      puff.material.emissive.copy(ember).multiplyScalar(2.3*Math.exp(-age*8))
    })
  }
}

export function boilingLake(root: T.Group, motion: MotionUniforms) {
  const lava = molten(motion)
  const lake = new T.Group()
  lake.userData.pickKind = '熔岩湖'
  lake.position.y = level
  root.add(lake)
  const pool = new T.Mesh(new T.CircleGeometry(.216, 96).rotateX(-Math.PI/2), lava)
  lake.add(pool)
  const sphere = new T.SphereGeometry(1, 20, 12)
  const bubbles = [[-.036,.103,.061],[-.108,-.034,.043],[.142,.038,.033],[.038,-.135,.031],[-.15,.053,.02],[.07,.135,.024]]
    .map(([x,z,r], i) => {
      const dome = new T.Mesh(new T.SphereGeometry(r, 24, 14), lava)
      const wave = new T.Mesh(new T.TorusGeometry(r,.0024,5,36).rotateX(-Math.PI/2), lava)
      dome.position.set(x,0,z)
      wave.position.set(x,.001,z)
      lake.add(dome, wave)
      return (time: number) => {
        const t = (time*(.43+.051*i) + .61 + .83*i)%1
        dome.position.y = -r*(1.02-.94*T.MathUtils.smoothstep(t,.04,.67))
        dome.scale.y = 1-.94*T.MathUtils.smoothstep(t,.68,.8)
        wave.visible = t > .72
        wave.scale.setScalar(.44+(t-.72)*3)
        wave.position.y = .001-(t-.72)*.012
      }
    })
  const splash = new T.Group()
  splash.position.set(.064,0,-.036)
  lake.add(splash)
  const crown = new T.CylinderGeometry(.035,.019,.04,64,5,true)
  const p = crown.attributes.position
  for (let i = 0; i < p.count; i++) {
    const h = (p.getY(i)+.02)*25
    const a = Math.atan2(p.getZ(i),p.getX(i))
    p.setY(i,h*(.024+.035*h**3*(.5+.5*Math.cos(a*7))) - .002)
  }
  const rim = new T.Mesh(crown,lava)
  splash.add(rim)
  const drops = Array.from({ length: 13 }, (_, i) => {
    const drop = new T.Mesh(sphere, lava)
    const size = .0035+.003*(1+Math.sin(i*14))
    drop.scale.set(size,1.33*size,size)
    splash.add(drop)
    return drop
  })
  const smoke = plume(root,motion)
  return (time: number) => {
    for (const animate of bubbles) animate(time)
    const phase = (time*.91+.34)%1
    rim.scale.y = .035 + Math.sin(Math.PI*phase)**3
    drops.forEach((drop,i) => {
      const t = (phase + i*.037)%1
      const radius = .018+.082*t
      drop.position.set(radius*Math.cos(i*2.4), (.29+.15*Math.sin(14*i))*t*(1-t)-.015, radius*Math.sin(i*2.4))
    })
    smoke(time)
  }
}
