"""Read the lab identity on stdin over SSH. Never print device identifiers or secrets."""
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile


def provision(folder, records):
    if not records or len(records) > 8 or any(
            not re.fullmatch(r'[A-Z0-9-]{4,32}:[a-f0-9]{64}', row) for row in records):
        sys.exit('无效登记输入')
    names = [row.split(':')[0] for row in records]
    if len(set(names)) != len(names):
        sys.exit('重复身份')
    folder.mkdir(mode=0o700, exist_ok=True)
    if folder.stat().st_mode & 0o077:
        sys.exit('凭据目录权限不正确')
    with tempfile.TemporaryDirectory(dir='/run') as tmp:
        temp = Path(tmp)
        observer = folder / 'monitor'
        if not observer.exists():
            with observer.open('x') as stream:
                stream.write(secrets.token_hex(32))
        # Temporary plaintext exists only in a restricted tmpfs during hashing.
        for name, lines in [('publish', records), ('readers', ['monitor:' + observer.read_text()])]:
            f = temp / name
            f.write_text(''.join(x + '\n' for x in lines))
            result = subprocess.run(['/opt/silifield-mqtt/usr/bin/mosquitto_passwd', '-U', f],
                                    capture_output=True)
            if result.returncode or any(':$' not in item for item in f.read_text().splitlines()):
                sys.exit('无法生成凭据摘要')
            (folder / (name + '.new')).write_bytes(f.read_bytes())
        (folder / 'topics.new').write_text(''.join(
            f'user {name}\ntopic write silifield/v1/devices/{name}/presence\n'
            f'topic write silifield/v1/devices/{name}/capabilities\n' for name in names))
        (folder / 'observe.new').write_text(
            'user monitor\ntopic read silifield/v1/devices/+/presence\n'
            'topic read silifield/v1/devices/+/capabilities\n')
        for name in ('topics', 'observe', 'publish', 'readers'):
            (folder / (name + '.new')).replace(folder / name)


if __name__ == '__main__':
    os.umask(0o077)
    provision(Path('/etc/silifield-mqtt'), sys.stdin.read(1024).splitlines())
