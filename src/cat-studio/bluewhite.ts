import url from './bluewhite-v1.bin?url'
import { parseStudioMesh } from './studioMesh'

export const blueAsset = 'bluewhite-v1'
let pending: Promise<ReturnType<typeof parseStudioMesh>> | undefined
export function loadBlue() {
  return pending ??= fetch(url).then(async response => {
    if (!response.ok) throw Error('猫咪模型加载失败')
    return parseStudioMesh(await response.arrayBuffer())
  }).catch(error => {
    pending = undefined
    throw error
  })
}
