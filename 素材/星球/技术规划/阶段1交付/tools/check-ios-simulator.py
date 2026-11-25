"""Bounded check on the existing simulator. Never connects a phone or installs SDKs."""
import json
import os
from pathlib import Path
import signal
import subprocess
import time

reports = Path('素材/星球/技术规划/阶段1交付/reports')
device = 'BD8BEFB4-D581-4CC4-8648-456CB75B2777'
commands = [
    ['xcrun', 'simctl', 'bootstatus', device, '-b'],
    ['xcrun', 'simctl', 'install', device, '.build/planet-preview-ios/Build/Products/Debug-iphonesimulator/App.app'],
    ['xcodegen', 'generate', '--spec', 'tests/ios/project.yml'],
    ['xcodebuild', '-project', 'tests/ios/ParityTests.xcodeproj', '-scheme', 'ParityUITests',
     '-destination', f'platform=iOS Simulator,id={device}', '-parallel-testing-enabled', 'NO',
     '-only-testing:ParityUITests/PlanetPreviewUITests', '-derivedDataPath', '.build/planet-preview-ios-tests',
     '-resultBundlePath', '.build/planet-preview-ios-tests-result.xcresult', 'CODE_SIGNING_ALLOWED=NO', 'test'],
]
results = []
try:
    for i, command in enumerate(commands):
        log = reports / f'ios-simulator-{i}.log'
        started = time.monotonic()
        with log.open('w') as output:
            process = subprocess.Popen(command, stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
            try:
                code = process.wait(timeout=180 if i == 3 else 90)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGTERM)
                try:
                    process.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait()
                code = 'timeout'
        results.append({'command': command, 'exitCode': code, 'seconds': round(time.monotonic() - started, 1), 'log': log.name})
        if code != 0:
            break
finally:
    subprocess.run(['xcrun', 'simctl', 'terminate', device, 'com.pawlink.petwater'], capture_output=True)
    shutdown = subprocess.run(['xcrun', 'simctl', 'shutdown', device], capture_output=True)
    (reports / 'ios-simulator-check.json').write_text(json.dumps({'device': device, 'phoneConnected': False, 'steps': results, 'nativeUiPassed': len(results) == 4 and results[-1]['exitCode'] == 0, 'restoredShutdown': shutdown.returncode == 0}, indent=2) + '\n')
print(json.dumps(results, indent=2))
raise SystemExit(0 if len(results) == 4 and results[-1]['exitCode'] == 0 else 1)
