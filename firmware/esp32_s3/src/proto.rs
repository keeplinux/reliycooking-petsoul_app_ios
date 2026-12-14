//! 与 App 共用的报文格式：20 字节分片与 AES-256-GCM 信封。
//! 规则必须与 App 侧 src/platform/deviceProtocol.ts 保持一致。

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use serde::{Deserialize, Serialize};

/// 单条报文的 UTF-8 字节上限，与 App 的 FrameReader 一致。
pub const MAX_MESSAGE: usize = 2048;
/// 每个分片携带的数据字节数。
pub const CHUNK: usize = 18;
/// 信封密文十六进制长度上限，与 App 的 open() 校验一致。
const MAX_CIPHER_HEX: usize = 4096;

#[derive(Debug)]
pub enum ProtoError {
    Frame,
    Format,
    Crypto,
}

#[derive(Serialize, Deserialize)]
struct Envelope {
    v: u32,
    nonce: String,
    cipher: String,
}

pub fn to_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(char::from_digit((byte >> 4) as u32, 16).unwrap_or('0'));
        out.push(char::from_digit((byte & 0x0f) as u32, 16).unwrap_or('0'));
    }
    out
}

pub fn from_hex(text: &str) -> Option<Vec<u8>> {
    if text.is_empty() || text.len() % 2 != 0 {
        return None;
    }
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(text.len() / 2);
    let mut index = 0;
    while index < bytes.len() {
        let high = (bytes[index] as char).to_digit(16)?;
        let low = (bytes[index + 1] as char).to_digit(16)?;
        out.push(((high << 4) | low) as u8);
        index += 2;
    }
    Some(out)
}

/// 标准 Base64（带填充）：照片数据用它比十六进制省四分之一字节，报文更短、分片更少。
pub fn to_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let triple = b0 << 16 | b1 << 8 | b2;
        out.push(TABLE[(triple >> 18 & 0x3F) as usize] as char);
        out.push(TABLE[(triple >> 12 & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[(triple >> 6 & 0x3F) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(triple & 0x3F) as usize] as char } else { '=' });
    }
    out
}

/// 硬件随机数，用于 challenge 与 GCM nonce。
pub fn random_bytes(len: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(len);
    while out.len() < len {
        let value = unsafe { esp_idf_svc::sys::esp_random() };
        for byte in value.to_le_bytes() {
            if out.len() == len {
                break;
            }
            out.push(byte);
        }
    }
    out
}

/// 接收端分片重组：序号从 0 连续递增，末帧标志为 1。
pub struct FrameBuffer {
    bytes: Vec<u8>,
    next: usize,
}

impl FrameBuffer {
    pub fn new() -> Self {
        Self {
            bytes: Vec::new(),
            next: 0,
        }
    }

    pub fn reset(&mut self) {
        self.bytes.clear();
        self.next = 0;
    }

    /// 推入一个分片，完整报文到齐时返回其文本。
    pub fn push(&mut self, packet: &[u8]) -> Result<Option<String>, ProtoError> {
        if packet.len() < 3 || packet.len() > 20 {
            self.reset();
            return Err(ProtoError::Frame);
        }
        let index = packet[0] as usize;
        let last = packet[1];
        if index == 0 {
            self.reset();
        }
        if index != self.next || last > 1 {
            self.reset();
            return Err(ProtoError::Frame);
        }
        self.next += 1;
        self.bytes.extend_from_slice(&packet[2..]);
        if self.bytes.len() > MAX_MESSAGE {
            self.reset();
            return Err(ProtoError::Frame);
        }
        if last == 1 {
            let text = String::from_utf8(self.bytes.clone()).map_err(|_| {
                self.reset();
                ProtoError::Frame
            })?;
            self.reset();
            return Ok(Some(text));
        }
        Ok(None)
    }
}

/// 把一条报文切成 App 期望的分片：[序号, 末帧标志, 数据]。
pub fn frames(text: &str) -> Vec<Vec<u8>> {
    let bytes = text.as_bytes();
    bytes
        .chunks(CHUNK)
        .enumerate()
        .map(|(index, chunk)| {
            let mut packet = Vec::with_capacity(chunk.len() + 2);
            packet.push(index as u8);
            packet.push(if (index + 1) * CHUNK >= bytes.len() { 1 } else { 0 });
            packet.extend_from_slice(chunk);
            packet
        })
        .collect()
}

pub fn seal(key: &[u8; 32], aad: &str, value: &serde_json::Value) -> Result<String, ProtoError> {
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| ProtoError::Crypto)?;
    let nonce = random_bytes(12);
    let plaintext = serde_json::to_vec(value).map_err(|_| ProtoError::Format)?;
    let output = cipher
        .encrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: &plaintext,
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| ProtoError::Crypto)?;
    let envelope = Envelope {
        v: 1,
        nonce: to_hex(&nonce),
        cipher: to_hex(&output),
    };
    serde_json::to_string(&envelope).map_err(|_| ProtoError::Format)
}

pub fn open(key: &[u8; 32], aad: &str, raw: &str) -> Result<serde_json::Value, ProtoError> {
    let envelope: Envelope = serde_json::from_str(raw).map_err(|_| ProtoError::Format)?;
    if envelope.v != 1 || envelope.nonce.len() != 24 || envelope.cipher.len() > MAX_CIPHER_HEX {
        return Err(ProtoError::Format);
    }
    let nonce = from_hex(&envelope.nonce).ok_or(ProtoError::Format)?;
    let ciphertext = from_hex(&envelope.cipher).ok_or(ProtoError::Format)?;
    if nonce.len() != 12 {
        return Err(ProtoError::Format);
    }
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| ProtoError::Crypto)?;
    let plaintext = cipher
        .decrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: &ciphertext,
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| ProtoError::Crypto)?;
    serde_json::from_slice(&plaintext).map_err(|_| ProtoError::Format)
}
