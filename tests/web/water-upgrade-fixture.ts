import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { WaterUpgrade } from '../../src/components/WaterUpgrade'
import type { UpgradeBridge } from '../../src/platform/waterLan'

export function mount(mode: 'busy' | 'cancel' | 'commit') {
  const current = { board: 'water-s3-16-v1', build: 1, ready: true, confirmed: true }
  const target = { ...current, build: 2, size: 8192, sha256: 'a'.repeat(64) }
  const host = document.body.appendChild(document.createElement('div'))
  host.style.cssText = 'position:fixed;inset:0;background:white;z-index:999999'
  const root = createRoot(host)
  let reports = 0
  let sessionId = ''
  let cancel = () => {}
  let notify: Parameters<UpgradeBridge['addListener']>[1]
  const bridge: UpgradeBridge = {
    async pickOTA({ session }) {
      sessionId = session
      return target
    },
    async request({ command }) {
      if (command.action !== 'status') throw Error()
      reports++
      if (reports === 2) throw Error()
      const ota = reports === 1 ? { ...current, ready: mode !== 'busy' } : { ...target, confirmed: reports > 3 }
      return { state: {
        ota, alarm: false, tankLow: false, dirtyFull: false, flow: false, pump: false, draining: false,
        drainOpen: false, light: 'off', lightOverride: null, wifi: null, uptime: 3,
      } }
    },
    async addListener(_, handler) {
      notify = handler
      return { remove: async () => {} }
    },
    async startOTA({ session }) {
      if (session !== sessionId) throw Error()
      host.dataset.starts = String(Number(host.dataset.starts ?? 0) + 1)
      notify({ session, size: target.size, offset: 4096 })
      notify({ session: 'other', size: target.size, offset: target.size })
      if (mode === 'cancel') return new Promise<void>((_, reject) => {
        cancel = () => reject({ code: 'CANCELLED' })
      })
      throw { code: 'COMMIT_UNKNOWN' }
    },
    async cancel({ session }) {
      if (session === sessionId) cancel()
    },
  }
  host.dataset.testid = 'upgrade'
  root.render(createElement(WaterUpgrade, { current, account: 'test', sn: 'test', onBack: () => root.unmount(), bridge }))
}
