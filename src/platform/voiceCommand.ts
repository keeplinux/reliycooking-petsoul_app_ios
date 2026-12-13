import type { ControlAction } from './control'

/** 一条可执行的语音意图：识别文本解析后的动作与中文说明 */
export type VoiceIntent = { action: ControlAction; label: string }

const numerals: Record<string, number> = {
  零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
}

const lightColors: [string, string][] = [
  ['红', 'red'], ['绿', 'green'], ['蓝', 'blue'], ['琥珀', 'amber'], ['白', 'white'],
]

/** 中文数字（0-99）或阿拉伯数字转整数；无法解析返回 null */
export function parseChineseNumber(text: string): number | null {
  if (/^\d+$/.test(text)) return Number(text)
  if (text.length === 1 && text in numerals) return numerals[text]
  const tens = text.match(/^([一二两三四五六七八九])?十([一二三四五六七八九])?$/)
  if (!tens) return null
  const high = tens[1] ? numerals[tens[1]] : 1
  const low = tens[2] ? numerals[tens[2]] : 0
  return high * 10 + low
}

/** 去掉空白与标点，保留数字、汉字和单位 */
function normalize(raw: string): string {
  return raw.replace(/[\s，。！？,.!?、：:；;"'“”‘’（）()]/g, '')
}

function clampSeconds(value: number): number {
  return Math.min(60, Math.max(1, Math.round(value)))
}

/** 文本里的时长：支持「十秒」「20秒」「一分钟」 */
function seconds(text: string): number | null {
  const minute = text.match(/(\d+|[零一二两三四五六七八九十]+)分钟/)
  if (minute) {
    const value = parseChineseNumber(minute[1])
    if (value != null) return clampSeconds(value * 60)
  }
  const second = text.match(/(\d+|[零一二两三四五六七八九十]+)秒/)
  if (second) {
    const value = parseChineseNumber(second[1])
    if (value != null) return clampSeconds(value)
  }
  return null
}

function light(mode: string, label: string): VoiceIntent {
  return { action: { action: 'light', mode }, label }
}

/**
 * 把识别文本解析成控制指令。解析不出时返回 null，由界面提示并放弃下发，
 * 不做猜测。顺序：换水 → 排水 → 流动水 → 灯光 → 加水 → 状态。
 */
export function parseVoiceCommand(raw: string): VoiceIntent | null {
  const text = normalize(raw)
  if (!text) return null

  if (/换水|换一盆水|换盆水/.test(text)) {
    return {
      action: { action: 'exchange', drainSeconds: 60, fillSeconds: 20 },
      label: '启动换水（排水 60 秒后补水 20 秒）',
    }
  }

  if (/排水/.test(text)) {
    const close = /关|停/.test(text)
    return { action: { action: 'drain', open: !close }, label: close ? '关闭排水阀' : '打开排水阀' }
  }

  if (/流动水|循环水|流水/.test(text)) {
    const off = /关|停/.test(text)
    return { action: { action: 'flow', on: !off }, label: off ? '关闭流动水' : '开启流动水' }
  }

  if (/灯/.test(text)) {
    if (/自动/.test(text)) return light('auto', '灯光自动')
    const color = lightColors.find(([name]) => text.includes(name))
    if (color) return light(color[1], `灯光${color[0]}`)
    if (/关|灭/.test(text)) return light('off', '关灯')
    if (/开|亮/.test(text)) return light('white', '开灯（白光）')
    return null
  }

  if (/加水|供水|抽水|添水/.test(text)) {
    const value = seconds(text) ?? 10
    return { action: { action: 'pump', seconds: value }, label: `加水 ${value} 秒` }
  }

  if (/状态|刷新/.test(text)) return { action: { action: 'status' }, label: '刷新状态' }

  return null
}
