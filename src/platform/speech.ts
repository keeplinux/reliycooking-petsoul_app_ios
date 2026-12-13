import { Capacitor } from '@capacitor/core'
import { SpeechRecognition } from '@capacitor-community/speech-recognition'

/** 一次语音识别会话；stop() 后不再回调 */
export type SpeechHandle = { stop: () => Promise<void> }

/**
 * 开始一次中文语音识别。识别结果通过 onResult 回调（可能多次，取最后一次），
 * 识别结束（静音或被停止）时回调 onEnd。只在原生平台可用。
 */
export async function startSpeech(
  onResult: (text: string) => void,
  onEnd: () => void,
): Promise<SpeechHandle> {
  if (!Capacitor.isNativePlatform()) throw new Error('语音录入需要在 iPhone 上使用')
  const { available } = await SpeechRecognition.available()
  if (!available) throw new Error('这台设备不支持语音识别')
  const permission = await SpeechRecognition.requestPermissions()
  if (permission.speechRecognition !== 'granted') {
    throw new Error('请在系统设置中允许本 App 使用麦克风与语音识别')
  }
  const partial = await SpeechRecognition.addListener('partialResults', (data) => {
    const text = data.matches?.[0]
    if (text) onResult(text)
  })
  const state = await SpeechRecognition.addListener('listeningState', (data) => {
    if (data.status === 'stopped') onEnd()
  })
  try {
    await SpeechRecognition.start({ language: 'zh-CN', maxResults: 1, partialResults: true, popup: false })
  } catch (error) {
    await partial.remove()
    await state.remove()
    throw error instanceof Error ? error : new Error('语音识别启动失败')
  }
  return {
    stop: async () => {
      await SpeechRecognition.stop().catch(() => {})
      await partial.remove().catch(() => {})
      await state.remove().catch(() => {})
    },
  }
}
