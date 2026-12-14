"""校验整板备份，可选输出全新私有文件供 USB 人工恢复。绝不访问串口。"""
from pathlib import Path
import hashlib
import os
import sys

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.exceptions import InvalidTag

if len(sys.argv) not in (3, 4):
    sys.exit('参数为备份目录、恢复密钥文件、可选的新文件路径')
os.umask(0o077)
folder = Path(sys.argv[1]).resolve()
key = Path(sys.argv[2]).resolve()
if key.stat().st_mode & 0o077:
    sys.exit('密钥文件权限过宽')
raw = (folder / 'flash.aes').read_bytes()
if len(raw) != 0x1000000 + 28:
    sys.exit('备份长度错误')
try:
    image = AESGCM(key.read_bytes()).decrypt(raw[:12], raw[12:], None)
except (InvalidTag, ValueError):
    sys.exit('密钥不匹配或备份损坏')
if hashlib.sha256(image).hexdigest() != (folder / 'flash.sha256').read_text().split()[0]:
    sys.exit('摘要不匹配')
if len(sys.argv) == 4:
    output = Path(sys.argv[3]).resolve()
    if output.is_relative_to(Path(__file__).resolve().parents[1]) or output.parent.stat().st_mode & 0o077:
        sys.exit('请使用仓库外私有目录')
    with output.open('xb') as out:
        out.write(image)
print('16 MiB 备份解密和摘要验证通过')
