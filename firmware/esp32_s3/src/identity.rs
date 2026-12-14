// OTA 镜像只从独立分区读取每机身份，不引用本地出厂配置。
use esp_idf_svc::sys::*;
use std::sync::OnceLock;

pub const DEVICE_PRODUCT: &str = "smart-water";
static ID: OnceLock<(String, String)> = OnceLock::new();

pub fn init() -> bool {
    let mut handle = 0;
    let mut buf = [0u8; 97];
    let mut len = buf.len();
    let ok = unsafe {
        if nvs_flash_init_partition(c"identity".as_ptr()) != 0 ||
            nvs_open_from_partition(c"identity".as_ptr(), c"water".as_ptr(), nvs_open_mode_t_NVS_READONLY, &mut handle) != 0 {
            return false;
        }
        let code = nvs_get_blob(handle, c"device".as_ptr(), buf.as_mut_ptr().cast(), &mut len);
        nvs_close(handle);
        code == 0
    };
    if !ok || len > buf.len() { return false }
    let Ok(raw) = std::str::from_utf8(&buf[..len]) else { return false };
    let Some((sn, key)) = raw.split_once(':') else { return false };
    if !(4..=32).contains(&sn.len()) || !sn.bytes().all(|v| v.is_ascii_uppercase() || v.is_ascii_digit() || v == b'-')
        || key.len() != 64 || !key.bytes().all(|v| v.is_ascii_hexdigit()) || key.bytes().all(|v| v == b'0') { return false }
    ID.set((sn.to_owned(), key.to_owned())).is_ok()
}

pub fn sn() -> &'static str { &ID.get().expect("identity").0 }
pub fn key_hex() -> &'static str { &ID.get().expect("identity").1 }

// 缺少独立凭据时只保留局域网服务，绝不回退使用 QR 配网密钥。
pub fn cloud_password() -> Option<String> {
    let mut handle = 0;
    let mut buf = [0u8; 64];
    let mut len = buf.len();
    unsafe {
        if nvs_open_from_partition(c"identity".as_ptr(), c"water".as_ptr(), nvs_open_mode_t_NVS_READONLY, &mut handle) != 0 {
            return None;
        }
        let code = nvs_get_blob(handle, c"cloud".as_ptr(), buf.as_mut_ptr().cast(), &mut len);
        nvs_close(handle);
        if code != 0 || len != buf.len() { return None; }
    }
    let secret = std::str::from_utf8(&buf).ok()?;
    (secret.bytes().all(|b| b.is_ascii_hexdigit()) && !secret.bytes().all(|b| b == b'0')
        && !secret.eq_ignore_ascii_case(key_hex())).then(|| secret.to_owned())
}
