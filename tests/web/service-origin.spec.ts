import { expect, test } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Guards the isolation promise: the suite must talk to this worktree's server, not a
// neighbouring one on the same machine. These files are served byte for byte, so
// comparing them with the local copies proves which checkout answered. A worktree
// that needs a harder identity check can drop a `verify-marker.txt` in its root.
const root = process.cwd()
const sampled = ['package.json', 'AGENTS.md', 'verify-marker.txt'].filter(file => existsSync(join(root, file)))

test('Web 验收只连接本工作树的服务', async ({ request, baseURL }) => {
  expect(baseURL).toBeTruthy()
  for (const file of sampled) {
    const response = await request.get('/' + file)
    expect(response.ok(), `${file} 未能从 ${baseURL} 读取`).toBe(true)
    const served = await response.body()
    expect(served.equals(readFileSync(join(root, file))), `${baseURL} 返回的 ${file} 与本工作树不一致`).toBe(true)
  }
})
