import { defineConfig } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'

// Every run talks to a service this worktree owns. A shared machine may host
// several worktrees, so the default port is only a preference: a dev server that
// belongs to another checkout is never reused. PLAYWRIGHT_BASE_ORIGIN (or
// PLAYWRIGHT_PORT) pins the address and turns an occupied port into a failure.
const HOST = '127.0.0.1'
const DEFAULT_PORT = 4173
const SCAN_PORTS = 10
const ROOT = realpathSync(process.cwd())

type PortState = { kind: 'free' } | { kind: 'ours' } | { kind: 'busy'; owner?: string }

function originFor(port: number) {
  return `http://${HOST}:${port}`
}

function lsof(args: string[]): string | undefined {
  try { return execFileSync('lsof', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) }
  catch { return undefined }
}

function listenerPids(port: number): number[] {
  return (lsof(['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t']) ?? '')
    .split('\n').map(line => Number(line.trim())).filter(pid => Number.isInteger(pid) && pid > 0)
}

function processCwd(pid: number): string | undefined {
  const line = (lsof(['-a', '-p', String(pid), '-d', 'cwd', '-Fn']) ?? '')
    .split('\n').find(entry => entry.startsWith('n'))
  if (!line) return undefined
  try { return realpathSync(line.slice(1)) } catch { return undefined }
}

// Blocking HTTP probe in a child process, so the config stays a plain object.
function httpStatus(origin: string): number {
  const script = [
    "const http = require('node:http')",
    'const request = http.get(process.argv[1], response => process.exit(response.statusCode || 0))',
    'request.on("error", () => process.exit(0))',
    'request.setTimeout(3000, () => process.exit(0))',
  ].join('\n')
  return spawnSync(process.execPath, ['-e', script, origin + '/'], { timeout: 6000 }).status ?? 0
}

function portState(port: number, origin: string): PortState {
  const pids = listenerPids(port)
  if (!pids.length) {
    // Without lsof, a refused connection is the only proof the port is free.
    return httpStatus(origin) === 0 ? { kind: 'free' } : { kind: 'busy' }
  }
  const owner = pids.map(processCwd).find(cwd => cwd !== undefined)
  if (owner === ROOT && httpStatus(origin) === 200) return { kind: 'ours' }
  return { kind: 'busy', owner }
}

function portOf(value: string, label: string): number {
  const url = new URL(value)
  if (!/^https?:$/.test(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
    throw new Error(`[playwright] ${label} 必须是本机 HTTP 地址，收到 ${value}`)
  return Number(url.port || 80)
}

function chooseService(): { origin: string; reuse: boolean; why: string } {
  const explicitOrigin = process.env.PLAYWRIGHT_BASE_ORIGIN
  const explicitPort = process.env.PLAYWRIGHT_PORT ? Number(process.env.PLAYWRIGHT_PORT) : undefined
  if (explicitOrigin || explicitPort) {
    if (explicitOrigin && explicitPort && portOf(explicitOrigin, 'PLAYWRIGHT_BASE_ORIGIN') !== explicitPort)
      throw new Error(`[playwright] PLAYWRIGHT_BASE_ORIGIN（${explicitOrigin}）与 PLAYWRIGHT_PORT（${explicitPort}）不一致`)
    const port = explicitPort ?? portOf(explicitOrigin!, 'PLAYWRIGHT_BASE_ORIGIN')
    const origin = explicitOrigin ?? originFor(port)
    const state = portState(port, origin)
    if (state.kind === 'busy')
      throw new Error(`[playwright] 端口 ${port} 已被占用${state.owner ? `（${state.owner}）` : ''}，不是本工作树（${ROOT}）的服务。换一个端口，或释放它。`)
    return { origin, reuse: state.kind === 'ours', why: '指定地址' }
  }
  const preferred = portState(DEFAULT_PORT, originFor(DEFAULT_PORT))
  if (preferred.kind === 'ours') return { origin: originFor(DEFAULT_PORT), reuse: true, why: '本工作树已有服务' }
  if (preferred.kind === 'free') return { origin: originFor(DEFAULT_PORT), reuse: false, why: '默认端口空闲' }
  for (let port = DEFAULT_PORT + 1; port < DEFAULT_PORT + SCAN_PORTS; port++) {
    const state = portState(port, originFor(port))
    if (state.kind === 'free' || state.kind === 'ours')
      return { origin: originFor(port), reuse: state.kind === 'ours', why: `默认端口被占用（${preferred.owner ?? '未知进程'}），改用独立端口` }
  }
  throw new Error(`[playwright] ${DEFAULT_PORT}–${DEFAULT_PORT + SCAN_PORTS - 1} 均被占用，找不到可用端口。用 PLAYWRIGHT_BASE_ORIGIN 指定一个空闲地址。`)
}

const service = chooseService()
console.log(`[playwright] 服务地址 ${service.origin}（${service.why}）；工作树 ${ROOT}`)

export default defineConfig({
  testDir: './tests/web',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: service.origin, viewport: { width: 393, height: 852 }, deviceScaleFactor: 1, trace: 'retain-on-failure' },
  projects: [
    { name: 'android-chromium', use: { browserName: 'chromium', launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}, isMobile: true, hasTouch: true } },
    { name: 'ios-webkit', use: { browserName: 'webkit', isMobile: true, hasTouch: true } },
  ],
  // An owned server is reused as is; otherwise this run starts its own on the chosen
  // port. reuseExistingServer stays off so losing a race to another checkout fails
  // loudly instead of silently testing against a foreign build.
  webServer: service.reuse ? undefined : {
    command: `npm run dev -- --host ${HOST} --port ${new URL(service.origin).port} --strictPort`,
    url: service.origin,
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
