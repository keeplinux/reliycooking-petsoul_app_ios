"""Run a phase-0 check, retaining its actual exit status and bounded log."""
from pathlib import Path
from datetime import datetime, timezone
import argparse
import hashlib
import json
import os
import re
import signal
import subprocess
import time

parser = argparse.ArgumentParser()
parser.add_argument('check_id')
parser.add_argument('--timeout', type=int, default=600)
parser.add_argument('--cwd', default='.')
parser.add_argument('command', nargs=argparse.REMAINDER)
args = parser.parse_args()
command = args.command[1:] if args.command[:1] == ['--'] else args.command
if not command:
    parser.error('command required')
root = Path(__file__).resolve().parents[1]
folder = root / 'evidence/build'
folder.mkdir(parents=True, exist_ok=True)
started = datetime.now(timezone.utc).isoformat()
begin = time.monotonic()
timed_out = False
try:
    process = subprocess.Popen(command, cwd=args.cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True)
    try:
        output, _ = process.communicate(timeout=args.timeout)
        code = process.returncode
    except subprocess.TimeoutExpired:
        timed_out = True
        os.killpg(process.pid, signal.SIGTERM)
        try:
            output, _ = process.communicate(timeout=10)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            output, _ = process.communicate()
        code = 124
except subprocess.TimeoutExpired as error:
    timed_out = True
    code = 124
    output = (error.stdout or b'') + (error.stderr or b'')
    if isinstance(output, bytes):
        output = output.decode(errors='replace')
except OSError as error:
    code, output = 127, str(error)
output = re.sub(r'\x1b\[[0-9;]*m', '', output)
output = re.sub(r'\b[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\b', '[DEVICE_ID_REDACTED]', output, flags=re.I)
output = re.sub(r'\b[0-9A-F]{8}-[0-9A-F]{16}\b', '[DEVICE_ID_REDACTED]', output, flags=re.I)
log = folder / (args.check_id + '.log')
log.write_text(output)
record = {'id': args.check_id, 'startedAtUTC': started, 'durationSeconds': round(time.monotonic() - begin, 3),
          'command': command, 'cwd': str(Path(args.cwd).resolve()), 'exitCode': code, 'timedOut': timed_out,
          'status': 'passed' if code == 0 else 'failed', 'log': str(log.relative_to(root)),
          'logSha256': hashlib.sha256(log.read_bytes()).hexdigest()}
(folder / (args.check_id + '.json')).write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(record, ensure_ascii=False))
print(output[-1800:])
raise SystemExit(code)
