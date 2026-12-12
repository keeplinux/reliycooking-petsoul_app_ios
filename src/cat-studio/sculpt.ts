import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { breeds, valueOf, type Field, type Shape } from './shape'

function dimensions(shape: Shape) {
  const delta = (key: Field) => valueOf(shape, key) / 50 - 1
  const build = shape.body === '圆润' ? 1 : shape.body === '修长' ? -1 : 0
  const fluff = delta('毛发蓬松度')
  return {
    delta,
    head: 1 + .12 * delta('脸宽') + .04 * build + .03 * fluff,
    height: 1 + .12 * delta('脸长'),
    lift: .023 * delta('腿长') - .009 * build,
    muzzle: .009 * delta('口鼻突出度'),
    noseY: .007 * delta('鼻梁高度'),
    width: 1 + .14 * build + .18 * delta('胖瘦') + .08 * fluff,
    length: 1 - .08 * build + .13 * delta('身长'),
  }
}

// The GLB stores the muzzle and the ear lining after the outer shell.
// Subdivision keeps the original triangle order and the saved paint indices.
export function sculptPart(name: string, source: T.BufferGeometry, shape: Shape) {
  const geometry = source.clone()
  const p = geometry.attributes.position
  const c = geometry.attributes.color
  const { delta, head, height, lift, muzzle, noseY, width, length } = dimensions(shape)
  const breed = shape.breed
  const cheek = delta('脸颊饱满度')
  const chin = delta('下巴长度')
  const mouth = delta('嘴巴宽度')
  const earSize = 1 + .18 * delta('耳朵大小')
  const earSpacing = delta('耳距')
  const earTilt = delta('耳朵倾斜')
  const earHeight = delta('耳朵高度')
  const toe = 1 + .18 * delta('爪子大小')
  const thick = 1 + .24 * delta('尾巴粗细') + .28 * delta('尾巴蓬松度')
  const bend = delta('弯曲程度')
  const tailLength = delta('尾巴长度')
  const base = new T.Color(breeds[breed].base)
  const accent = new T.Color(breeds[breed].accent)
  const white = new T.Color('#fff6e9')
  const pink = new T.Color('#e69890')
  const orange = new T.Color('#e48641')
  const tint = new T.Color()
  const ear = name.startsWith('ear')
  const paw = name.startsWith('paw')
  const isHead = name === 'cat_head'
  const tail = name === 'tail'
  const faceEnd = ear ? 708 : 960
  const innerStart = ear || isHead ? geometry.index!.getX(faceEnd * 16) : Infinity
  const bridgeStart = isHead ? geometry.index!.getX(1500 * 16) : Infinity
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const ax = Math.abs(x)
    let X = x, Y = y, Z = z
    const inner = i >= innerStart
    const blaze = isHead && z > 0 && ax < .019 - y * .65
    const bib = name === 'cat_body' && y < .09 + z * .47
    const mask = isHead && z > 0 && Math.hypot(x, y + .012) < .065
    tint.copy(base)
    if (breed === '英短蓝白') {
      const boundary = isHead && z > 0 ? .019 - y * .65 - ax
        : paw ? -.009 - y : name === 'cat_body' ? .09 + z * .47 - y : -.02
      tint.lerp(white, T.MathUtils.smoothstep(boundary, -.007, .007))
    }
    if ((breed === '暹罗猫' || breed === '布偶猫') && (ear || tail || (paw && y < 0) || (mask && (breed === '暹罗猫' || !blaze)))) tint.copy(accent)
    if (breed === '三花猫') {
      const patch = Math.sin(x * 59 + y * 23) + Math.cos(z * 53 - y * 46)
      if (patch > .55) tint.copy(orange)
      if (patch < -.48) tint.copy(accent)
    }
    if (breed === '橘猫' || breed === '美短银虎斑') {
      const stripe = isHead ? x * 255 + Math.sin(y * 48) : (paw || tail ? y : z) * 159 + 2 * Math.cos(x * 29)
      tint.lerp(accent, T.MathUtils.smoothstep(Math.cos(stripe), .32, .99) * .86)
      if (blaze || bib || (paw && y < -.02)) tint.lerp(white, .89)
    }
    if (isHead) {
      X *= head * (1 + .12 * cheek * T.MathUtils.smoothstep(-y, 0, .04))
      Y = y * height + lift + Math.min(y, 0) * .13 * chin
      if (inner) {
        // Pull the original broad muzzle below the eyes and soften the central ridge.
        X *= i >= bridgeStart ? .6 : .65 + .13 * mouth
        Y = lift + (i >= bridgeStart ? y * .5 - .008 : y * .72 - .018) + noseY
        Z = z * .91 + muzzle * .65
        if (i >= bridgeStart) Z *= .73
        if (breed !== '暹罗猫' && breed !== '黑猫') tint.lerp(white, .72)
      }
    } else if (ear) {
      const side = Math.sign(x)
      const size = earSize
      X = side * (.054 * head + .008 * earSpacing + (y - .04) * .23 * earTilt) + (x - side * .054) * size
      Y = lift + .04 * height + (y - .04) * size * (1 + .17 * earHeight)
      if (inner) tint.copy(pink)
    } else if (paw) {
      X *= toe
      Z *= toe
      Y += lift * T.MathUtils.smoothstep(y, -.035, .04)
    } else if (tail) {
      const curl = T.MathUtils.smoothstep(y, 0, .14)
      X = x * thick + curl * .06 * bend
      Y = y * (1 + .24 * tailLength) + lift
      Z = (z + .06 * curl) * thick - .06 * curl - .08 * (length - 1)
    } else {
      X *= width
      Y += lift + (y - .11) * (width - 1) * .45
      Z *= length
    }
    p.setXYZ(i, X, Y, Z)
    const grain = .96 + .08 * ((i * 16807 % 101) / 100)
    c.setXYZ(i, tint.r * grain, tint.g * grain, tint.b * grain)
  }
  geometry.computeBoundingSphere()
  geometry.computeBoundingBox()
  return geometry
}

export function sculptFace(shape: Shape) {
  const { delta, head, lift, muzzle, noseY } = dimensions(shape)
  const pieces: T.BufferGeometry[] = []
  function oval(x: number, y: number, z: number, w: number, h: number, d: number, color: T.ColorRepresentation, angle = 0) {
    const part = new T.SphereGeometry(1, 24, 16)
    part.scale(w, h, d).rotateZ(angle).translate(x, y + lift, z)
    const tint = new T.Color(color)
    const colors = new T.BufferAttribute(new Float32Array(part.attributes.position.count * 3), 3)
    for (let i = 0; i < colors.count; i++) {
      const light = .82 + .32 * part.attributes.normal.getY(i)
      colors.setXYZ(i, tint.r * light, tint.g * light, tint.b * light)
    }
    part.setAttribute('color', colors)
    pieces.push(part)
  }
  const iris = new T.Color().setHSL(valueOf(shape, '虹膜色相') / 100, .77, .4, T.SRGBColorSpace)
  for (const side of [-1, 1]) {
    const x = side * (.034 * head + .007 * delta('眼距'))
    const y = .009
    const z = .074 * Math.sqrt(1 - (x / (.089 * head)) ** 2)
    const r = .014 * (1 + .24 * delta('眼睛大小'))
    const tilt = side * .36 * delta('眼角倾斜')
    oval(x, y, z, r * 1.11, r, .008, '#271f20', tilt)
    oval(x, y, z + .003, r, r * .88, .006, iris, tilt)
    oval(x, y, z + .007, r * (.5 + .27 * delta('瞳孔大小')), r * .77, .003, '#110e13', tilt)
    oval(x - r * .29, y + r * .39, z + .0095, .0027, .0027, .001, '#ffffff')
    oval(x + r * .35, y - r * .28, z + .0095, .0012, .0012, .001, '#fff8e9')
    oval(side * .005, noseY - .027, Math.max(.076, .086 + muzzle * .65), .006, .00085, .001, '#693e37', side * .25)
  }
  const nose = 1 + .28 * delta('鼻子大小')
  oval(0, noseY - .019, Math.max(.076, .085 + muzzle * .65), .007 * nose, .0046 * nose, .0038, '#db8078')
  const geometry = mergeGeometries(pieces)
  pieces.forEach(piece => piece.dispose())
  return geometry
}
