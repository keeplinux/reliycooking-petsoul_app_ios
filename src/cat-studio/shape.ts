export const sections = {
  脸型: ['脸宽', '脸长', '脸颊饱满度', '下巴长度'],
  眼睛: ['眼睛大小', '眼距', '眼角倾斜', '瞳孔大小', '虹膜色相'],
  耳朵: ['耳朵大小', '耳距', '耳朵高度', '耳朵倾斜'],
  鼻口: ['鼻子大小', '鼻梁高度', '嘴巴宽度', '口鼻突出度'],
  身材: ['身长', '胖瘦', '腿长', '爪子大小', '毛发蓬松度'],
  毛发: ['毛发长度', '毛发密度'],
  尾巴: ['尾巴长度', '尾巴粗细', '弯曲程度', '尾巴蓬松度'],
} as const

export type Section = keyof typeof sections
export type Field = typeof sections[Section][number]
export const bodies = ['圆润', '匀称', '修长'] as const
export type Shape = { blueVersion?: 1; body: typeof bodies[number]; breed: keyof typeof breeds; values: Partial<Record<Field, number>> }
type Breed = { base: string; accent: string; values: Shape['values'] }
export const breeds = {
  英短蓝白: { base: '#737e93', accent: '#fff8ed', values: { 脸宽: 64, 脸颊饱满度: 75, 虹膜色相: 11 } },
  暹罗猫: { base: '#ead8bd', accent: '#493633', values: { 耳朵大小: 72, 脸宽: 32, 虹膜色相: 57 } },
  橘猫: { base: '#efa055', accent: '#b65726', values: { 脸颊饱满度: 65, 虹膜色相: 16 } },
  布偶猫: { base: '#ffefd9', accent: '#887061', values: { 毛发蓬松度: 95, 尾巴蓬松度: 96, 虹膜色相: 59 } },
  美短银虎斑: { base: '#aaa9a6', accent: '#48454a', values: { 虹膜色相: 23, 耳朵高度: 60 } },
  三花猫: { base: '#fff5e4', accent: '#343036', values: { 虹膜色相: 15, 眼睛大小: 62 } },
  纯白猫: { base: '#fff9f2', accent: '#fff9f2', values: { 虹膜色相: 54, 毛发蓬松度: 72 } },
  黑猫: { base: '#302d34', accent: '#201f22', values: { 虹膜色相: 14, 眼睛大小: 68 } },
} satisfies Record<string, Breed>

export const initialShape: Shape = { body: '圆润', breed: '英短蓝白', values: {} }
export function valueOf(shape: Shape, key: Field) {
  const breed: Breed = breeds[shape.breed]
  return shape.values[key] ?? breed.values[key] ?? (key === '毛发长度' ? (shape.breed === '布偶猫' ? 78 : 18) : key === '毛发密度' ? 62 : 50)
}

export function validShape(shape?: Shape) {
  return shape && bodies.includes(shape.body) && Object.hasOwn(breeds, shape.breed)
    && shape.values && typeof shape.values === 'object'
    && Object.values(shape.values).every(n => Number.isFinite(n) && n >= 0 && n <= 100)
    ? shape : undefined
}
