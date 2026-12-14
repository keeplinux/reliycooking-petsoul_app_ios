"""为无水路的 16 MiB S3 实验板准备离线迁移文件。只读备份，绝不连接设备。"""
from pathlib import Path
import binascii
import hashlib
import os
import re
import struct
import subprocess
import sys
import tempfile

from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def require(ok, message):
    if not ok:
        sys.exit(message)


os.umask(0o077)
root = Path(__file__).resolve().parents[1]
backup = Path(sys.argv[1]).resolve()
dest = backup.parent
require(not dest.is_relative_to(root) and not (dest.stat().st_mode & 0o077)
        and not (backup.stat().st_mode & 0o077), '请使用仓库外私有目录和备份文件')
data = backup.read_bytes()
require(len(data) == 0x1000000 and data[0] == data[0x10000] == 0xe9, '备份不完整')
parts = [(1, 2, 0x9000, 0x6000, b'nvs'), (1, 1, 0xf000, 4096, b'phy_init'),
         (0, 0, 0x10000, 0x300000, b'factory')]
for index, part in enumerate(parts):
    magic, kind, sub, start, size, name, flags = struct.unpack_from('<HBBII16sI', data, 0x8000 + index * 32)
    require(magic == 0x50aa and not flags and (kind, sub, start, size, name.rstrip(b'\0')) == part, '旧分区不匹配')
require(data[0x8060:0x8070] == b'\xeb\xeb' + b'\xff' * 14
        and hashlib.md5(data[0x8000:0x8060]).digest() == data[0x8070:0x8080]
        and data[0x310000:] == b'\xff' * 0xcf0000, '旧表校验失败或扩展区已占用')
config = (root / 'firmware/esp32_s3/src/device_config.rs').read_bytes()
sn = re.search(rb'DEVICE_SN: &str = "([A-Z0-9-]{4,32})"', config)[1]
key = re.search(rb'DEVICE_KEY_HEX: &str = "([a-fA-F0-9]{64})"', config)[1]
app = (root / '.build/water-ota/1/application.bin').read_bytes()
require(b'WATER-S3-OTA-V1:0000000001!' in app and len(app) <= 0x300000, '基线镜像不匹配')
for item in [sn, key]:
    require(item in data[0x10000:0x310000] and item not in app, '原设备身份或镜像检查失败')
require(bytes.fromhex(key.decode()) not in app, '镜像含设备密钥')
restore = dest.parent / (dest.name + '.restore-key')
with restore.open('xb') as out:
    out.write(AESGCM.generate_key(bit_length=256))
aes = AESGCM(restore.read_bytes())
iv = os.urandom(12)
encrypted = dest / 'flash.aes'
with encrypted.open('xb') as out:
    out.write(iv + aes.encrypt(iv, data, None))
raw = encrypted.read_bytes()
require(aes.decrypt(raw[:12], raw[12:], None) == data, '加密备份验证失败')
(dest / 'flash.sha256').write_text(hashlib.sha256(data).hexdigest() + '  flash.bin\n')
generator = Path(os.environ['IDF_PATH']) / 'components/nvs_flash/nvs_partition_generator/nvs_partition_gen.py'
with tempfile.TemporaryDirectory(dir=dest) as tmp:
    csv = Path(tmp) / 'nvs.csv'
    csv.write_text('key,type,encoding,value\nwater,namespace,,\ndevice,data,hex2bin,' + (sn+b':'+key).hex() + '\n')
    subprocess.run([sys.executable, str(generator), 'generate', str(csv), str(dest / 'identity.bin'), '0x6000'],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
identity = (dest / 'identity.bin').read_bytes()
require(len(identity) == 0x6000 and sn+b':'+key in identity, '身份分区校验失败')
ota = bytearray(b'\xff' * 8192)
struct.pack_into('<I20sII', ota, 0, 1, b'\xff'*20, 2, binascii.crc32(struct.pack('<I', 1), 0xffffffff))
(dest / 'otadata.bin').write_bytes(ota)
print('旧分区、身份、加密备份解密及基线通过，已准备迁移文件。')
