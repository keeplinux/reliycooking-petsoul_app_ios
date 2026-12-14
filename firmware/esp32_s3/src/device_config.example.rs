//! 出厂身份模板。复制为 device_config.rs 并填入本机密钥；该文件已被 .gitignore 忽略。
//! 密钥必须与 App 扫描的机身二维码一致（scripts/create-device-qr.mjs 生成）。

pub const DEVICE_SN: &str = "SF000001";
pub const DEVICE_PRODUCT: &str = "smart-water";
pub const DEVICE_KEY_HEX: &str = "0000000000000000000000000000000000000000000000000000000000000000";
