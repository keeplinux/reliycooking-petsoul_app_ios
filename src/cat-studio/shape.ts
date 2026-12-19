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
export type CoatPattern = 'source' | 'solid' | 'tabby' | 'bicolor' | 'ticked' | 'pointed' | 'ragdoll' | 'calico'
type Breed = { base: string; accent: string; values: Shape['values']; pattern: CoatPattern; aliases?: string[] }
export const breeds = {
  英短蓝白: { base: '#737e93', accent: '#fff8ed', values: { 脸宽: 64, 脸颊饱满度: 75, 虹膜色相: 11, 毛发长度: 50, 毛发密度: 80 }, pattern: 'source', aliases: ['英国短毛猫', '英短', 'British Shorthair'] },
  暹罗猫: { base: '#ead8bd', accent: '#493633', values: { 耳朵大小: 72, 脸宽: 32, 虹膜色相: 57 }, pattern: 'pointed', aliases: ['Siamese'] },
  橘猫: { base: '#efa055', accent: '#b65726', values: { 脸颊饱满度: 65, 虹膜色相: 16 }, pattern: 'tabby', aliases: ['橘色虎斑猫', 'Orange Tabby'] },
  布偶猫: { base: '#ffefd9', accent: '#887061', values: { 毛发蓬松度: 95, 尾巴蓬松度: 96, 虹膜色相: 59 }, pattern: 'ragdoll', aliases: ['Ragdoll'] },
  美短银虎斑: { base: '#aaa9a6', accent: '#48454a', values: { 虹膜色相: 23, 耳朵高度: 60 }, pattern: 'tabby', aliases: ['美国短毛猫', '美短', 'American Shorthair'] },
  三花猫: { base: '#fff5e4', accent: '#343036', values: { 虹膜色相: 15, 眼睛大小: 62 }, pattern: 'calico', aliases: ['Calico'] },
  纯白猫: { base: '#fff9f2', accent: '#fff9f2', values: { 虹膜色相: 54, 毛发蓬松度: 72 }, pattern: 'solid', aliases: ['White Cat'] },
  黑猫: { base: '#302d34', accent: '#201f22', values: { 虹膜色相: 14, 眼睛大小: 68 }, pattern: 'solid', aliases: ['Black Cat'] },
  缅因猫: {
    base: '#9b7b5b', accent: '#5f4632', pattern: 'tabby', aliases: ['缅因库恩猫', 'Maine Coon'],
    values: { 脸宽: 58, 脸长: 58, 脸颊饱满度: 55, 眼睛大小: 46, 虹膜色相: 14, 耳朵大小: 82, 耳朵高度: 72, 耳朵倾斜: 55, 身长: 72, 腿长: 65, 毛发蓬松度: 92, 毛发长度: 78, 毛发密度: 88, 尾巴长度: 80, 尾巴蓬松度: 94 },
  },
  波斯猫: {
    base: '#f0e4d0', accent: '#d5c0a3', pattern: 'solid', aliases: ['Persian'],
    values: { 脸宽: 58, 脸长: 42, 脸颊饱满度: 88, 下巴长度: 40, 口鼻突出度: 20, 鼻梁高度: 65, 眼睛大小: 52, 虹膜色相: 10, 耳朵大小: 36, 耳朵高度: 40, 身长: 40, 腿长: 35, 毛发蓬松度: 95, 毛发长度: 90, 毛发密度: 92, 尾巴长度: 55, 尾巴蓬松度: 90 },
  },
  异国短毛猫: {
    base: '#d9b183', accent: '#8d6845', pattern: 'tabby', aliases: ['加菲猫', '异短', 'Exotic Shorthair'],
    values: { 脸宽: 60, 脸长: 44, 脸颊饱满度: 92, 下巴长度: 42, 口鼻突出度: 20, 鼻梁高度: 65, 眼睛大小: 52, 虹膜色相: 10, 耳朵大小: 38, 耳朵高度: 42, 身长: 42, 腿长: 36, 毛发蓬松度: 82, 毛发长度: 28, 毛发密度: 80, 尾巴长度: 55, 尾巴蓬松度: 78 },
  },
  德文卷毛猫: {
    base: '#8e99a5', accent: '#fff8ed', pattern: 'bicolor', aliases: ['德文猫', 'Devon Rex'],
    values: { 脸宽: 48, 脸颊饱满度: 42, 眼睛大小: 62, 虹膜色相: 37, 耳朵大小: 88, 耳朵高度: 76, 耳朵倾斜: 60, 身长: 55, 腿长: 65, 胖瘦: 40, 毛发蓬松度: 40, 毛发长度: 16, 毛发密度: 50, 尾巴长度: 65, 尾巴粗细: 55, 尾巴蓬松度: 45 },
  },
  阿比西尼亚猫: {
    base: '#b77b4b', accent: '#6e4326', pattern: 'ticked', aliases: ['阿比', 'Abyssinian'],
    values: { 脸宽: 53, 脸颊饱满度: 42, 眼睛大小: 55, 眼角倾斜: 58, 虹膜色相: 38, 耳朵大小: 78, 耳朵高度: 70, 身长: 75, 腿长: 78, 胖瘦: 40, 毛发蓬松度: 35, 毛发长度: 16, 毛发密度: 55, 尾巴长度: 70, 尾巴粗细: 50, 尾巴蓬松度: 40 },
  },
} satisfies Record<string, Breed>

export const initialShape: Shape = { body: '圆润', breed: '英短蓝白', values: {} }
export function valueOf(shape: Shape, key: Field) {
  const breed: Breed = breeds[shape.breed]
  return shape.values[key] ?? breed.values[key] ?? (key === '毛发长度' ? (shape.breed === '布偶猫' ? 78 : 18) : key === '毛发密度' ? 62 : 50)
}

export function isDefaultShape(shape: Shape) {
  if (shape.body !== initialShape.body || shape.breed !== initialShape.breed) return false
  return (Object.keys(sections) as Section[]).every(section =>
    sections[section].every(field => valueOf(shape, field) === valueOf(initialShape, field)))
}

export function validShape(shape?: Shape) {
  return shape && bodies.includes(shape.body) && Object.hasOwn(breeds, shape.breed)
    && shape.values && typeof shape.values === 'object'
    && Object.values(shape.values).every(n => Number.isFinite(n) && n >= 0 && n <= 100)
    ? shape : undefined
}
