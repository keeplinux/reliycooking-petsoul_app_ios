import { spawnSync } from 'node:child_process'

// All-platform sync is deliberately excluded: this workstream develops iOS only.
const commands = [['npm', ['run', 'build']]]
if (process.argv.includes('--ios')) commands.push(
  ['npx', ['cap', 'sync', 'ios']],
  ['xcodebuild', ['-project', 'ios/App/App.xcodeproj', '-scheme', 'App', '-configuration', 'Debug', '-sdk', 'iphonesimulator', '-derivedDataPath', '.build/planet-preview-ios', 'CODE_SIGNING_ALLOWED=NO', 'build']],
)
for (const [command, args] of commands) {
  const result = spawnSync(command, args, { stdio: 'inherit', env: { ...process.env, VITE_PLANET_PREVIEW: '1' } })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
