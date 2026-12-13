import { expect, test } from '@playwright/test'
import { parseChineseNumber, parseVoiceCommand } from '../../src/platform/voiceCommand'

test('中文数字与时长解析', () => {
  expect(parseChineseNumber('十')).toBe(10)
  expect(parseChineseNumber('二十')).toBe(20)
  expect(parseChineseNumber('十五')).toBe(15)
  expect(parseChineseNumber('30')).toBe(30)
  expect(parseChineseNumber('两')).toBe(2)
  expect(parseChineseNumber('abc')).toBeNull()
})

test('语音指令解析为控制动作', () => {
  expect(parseVoiceCommand('加水十秒')).toEqual({ action: { action: 'pump', seconds: 10 }, label: '加水 10 秒' })
  expect(parseVoiceCommand('加水 25 秒')).toMatchObject({ action: { action: 'pump', seconds: 25 } })
  expect(parseVoiceCommand('加水一分钟')).toMatchObject({ action: { action: 'pump', seconds: 60 } })
  expect(parseVoiceCommand('加水')).toMatchObject({ action: { action: 'pump', seconds: 10 } })
  expect(parseVoiceCommand('打开流动水')).toMatchObject({ action: { action: 'flow', on: true } })
  expect(parseVoiceCommand('关闭流动水')).toMatchObject({ action: { action: 'flow', on: false } })
  expect(parseVoiceCommand('打开排水阀')).toMatchObject({ action: { action: 'drain', open: true } })
  expect(parseVoiceCommand('关闭排水阀')).toMatchObject({ action: { action: 'drain', open: false } })
  expect(parseVoiceCommand('启动换水')).toMatchObject({
    action: { action: 'exchange', drainSeconds: 60, fillSeconds: 20 },
  })
  expect(parseVoiceCommand('关灯')).toMatchObject({ action: { action: 'light', mode: 'off' } })
  expect(parseVoiceCommand('蓝灯')).toMatchObject({ action: { action: 'light', mode: 'blue' } })
  expect(parseVoiceCommand('灯光自动')).toMatchObject({ action: { action: 'light', mode: 'auto' } })
  expect(parseVoiceCommand('刷新状态')).toMatchObject({ action: { action: 'status' } })
})

test('听不懂的内容不解析成指令，不做猜测', () => {
  for (const text of ['', '   ', '今天天气不错', '你好', '灯']) {
    expect(parseVoiceCommand(text)).toBeNull()
  }
})

test('加水秒数限制在 1–60 秒', () => {
  expect(parseVoiceCommand('加水 200 秒')).toMatchObject({ action: { seconds: 60 } })
  expect(parseVoiceCommand('加水 0 秒')).toMatchObject({ action: { seconds: 1 } })
})
