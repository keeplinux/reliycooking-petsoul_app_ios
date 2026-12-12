import { expect, type Locator } from '@playwright/test'

export async function verifyModelRecovery(canvas: Locator) {
  const before = await canvas.screenshot()
  await canvas.evaluate(async node => {
    const gl = (node as HTMLCanvasElement).getContext('webgl2')!
    const extension = gl.getExtension('WEBGL_lose_context')!
    await new Promise<void>(resolve => {
      node.addEventListener('webglcontextrestored', () => resolve(), { once: true })
      node.addEventListener('webglcontextlost', () => setTimeout(() => extension.restoreContext(), 300), { once: true })
      extension.loseContext()
    })
  })
  await expect.poll(async () => (await canvas.screenshot()).equals(before)).toBe(true)
}
