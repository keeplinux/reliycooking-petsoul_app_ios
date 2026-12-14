"""Offline lab-only provisioning. Never opens a serial port or emits credentials."""
import argparse
from pathlib import Path
import os
import re
import secrets
import struct
import subprocess
import sys
import tempfile


def require(condition, message):
    if not condition:
        sys.exit(message)


def generate(folder, device, password=None):
    source = folder / 'source.csv'
    target = folder / 'image.bin'
    text = 'key,type,encoding,value\nwater,namespace,,\ndevice,data,hex2bin,' + device.hex() + '\n'
    if password:
        text += 'cloud,data,hex2bin,' + password.encode().hex() + '\n'
    source.write_text(text)
    tool = Path(os.environ['IDF_PATH']) / 'components/nvs_flash/nvs_partition_generator/nvs_partition_gen.py'
    result = subprocess.run([sys.executable, tool, 'generate', source, target, '0x6000'],
                            capture_output=True)
    require(result.returncode == 0, '身份分区生成失败')
    return target.read_bytes()


def prepare(backup, account, previous):
    base = backup.parent
    root = Path(__file__).resolve().parents[2]
    require(not base.is_relative_to(root) and not base.stat().st_mode & 0o077, '需要仓库外的私有目录')
    require(not backup.stat().st_mode & 0o077 and backup.stat().st_size == 0x1000000, '检查备份')
    raw = backup.read_bytes()
    for i, name, offset, size in [(4,b'identity',0x312000,0x6000), (6,b'ota_0',0x320000,0x500000),
                                  (7,b'ota_1',0x820000,0x500000)]:
        header = struct.unpack_from('<HBBII16sI', raw, 0x8000+i*32)
        require(header[0] == 0x50aa and header[3:5] == (offset,size) and header[5].rstrip(b'\0') == name,
                '不支持的分区布局')
    part = raw[0x312000:0x318000]
    device = re.search(rb'[A-Z0-9-]{4,32}:[A-Fa-f0-9]{64}', part)
    require(device, '缺少本机身份')
    value = device[0]
    serial, local = value.decode().split(':')
    old = None
    for file in (previous, account):
        if file:
            require(not file.is_relative_to(root) and not file.stat().st_mode & 0o077,
                    '凭据必须保存在仓库外且仅本人可读')
            record = file.read_text().strip()
            require(re.fullmatch(re.escape(serial)+':[a-f0-9]{64}', record), '账户与备份不匹配')
            require(record.split(':')[1] != local.lower(), '禁止复用配网凭据')
    if previous:
        old = previous.read_text().strip().split(':')[1]
    password = account.read_text().strip().split(':')[1] if account else secrets.token_hex(32)
    require(password != old and password != '0'*64, '请使用新凭据')
    with tempfile.TemporaryDirectory(dir=base) as a, tempfile.TemporaryDirectory(dir=base) as b:
        require(generate(Path(a), value, old) == part, '旧分区无法逐字节还原，停止')
        image = generate(Path(b), value, password)
        require(len(image)==len(part) and value in image and password.encode() in image, '生成校验失败')
    if not account:
        with (base / 'account').open('x') as out:
            out.write(serial+':'+password+'\n')
    with (base / 'identity.bin').open('xb') as out:
        out.write(image)
    print('独立身份已离线生成。未连接设备。')


if __name__ == '__main__':
    os.umask(0o077)
    args = argparse.ArgumentParser()
    args.add_argument('backup', type=Path)
    args.add_argument('--account', type=Path)
    args.add_argument('--previous', type=Path)
    opts = args.parse_args()
    prepare(opts.backup.resolve(), opts.account and opts.account.resolve(),
            opts.previous and opts.previous.resolve())
