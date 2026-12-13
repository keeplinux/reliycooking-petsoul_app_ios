import { test, expect } from '@playwright/test'

test.use({ trace: 'off' })

test('局域网只接受设备回执，读取状态与按钮串行，退出后不再发送', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const { createLanControl } = await import('/src/platform/' + 'waterLan.ts')
    const sn = 'LAN-CHECK'
    const calls: string[] = []
    const states: boolean[] = []
    let concurrent = 0
    let peak = 0
    const client = createLanControl({ sn, account: 'test' }, {
      request: async ({ command }: { command: { action: string } }) => {
        peak = Math.max(++concurrent, peak)
        calls.push(command.action)
        await new Promise(resolve => setTimeout(resolve, 20))
        concurrent--
        return { state: {
          uptime: 42, pump: false, draining: false, drainOpen: false, tankLow: false,
          dirtyFull: false, alarm: false, flow: command.action === 'flow', simulated: true,
        } }
      },
      cancel: async () => {},
    })
    const controller = new AbortController()
    await client.connectControl({ sn }, controller.signal, (s: { flow: boolean }) => states.push(s.flow))
    await Promise.all([client.sendControl({ action: 'flow', on: true }), client.sendControl({ action: 'status' })])
    controller.abort()
    const blocked = await client.sendControl({ action: 'pump' }).then(() => false, () => true)
    return { calls, states, peak, blocked }
  })
  expect(result).toEqual({ calls: ['status', 'flow', 'status'], states: [false, true, false], peak: 1, blocked: true })
})

test('局域网无有效状态时断开，丢弃排队动作', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const { createLanControl } = await import('/src/platform/' + 'waterLan.ts')
    const sn = 'LAN-CHECK'
    let lost = 0
    let updates = 0
    let requests = 0
    const client = createLanControl({ sn, account: 'test' }, {
      request: async () => { requests++; return { state: {} } },
      cancel: async () => {},
    })
    await Promise.allSettled([
      client.connectControl({ sn }, new AbortController().signal, () => updates++, () => lost++),
      client.sendControl({ action: 'pump', seconds: 10 }),
    ])
    return { updates, lost, requests }
  })
  expect(result).toEqual({ updates: 0, lost: 1, requests: 1 })
})

test('首次写入时取消只清理本次新增凭据，后续重绑按顺序提交', async ({ page }) => {
  await page.goto('/')
  const order = await page.evaluate(async () => {
    const { rememberWater } = await import('/src/platform/' + 'waterLan.ts')
    const calls: string[] = []
    const options = { account: 'test', sn: 'TEST-ONLY', ip: '192.0.2.10', token: '' }
    const bind = (cancel: boolean, created: boolean) => {
      const controller = new AbortController()
      return rememberWater(options, controller.signal, () => calls.push('commit'), {
        remember: async () => {
          calls.push('write')
          if (cancel) controller.abort()
          return { created }
        },
        forget: async () => { calls.push('forget') },
      })
    }
    await Promise.all([bind(true, true), bind(true, false), bind(false, true)])
    return calls
  })
  expect(order).toEqual(['write', 'forget', 'write', 'write', 'commit'])
})
