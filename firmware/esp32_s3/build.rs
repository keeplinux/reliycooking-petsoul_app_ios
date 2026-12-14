fn main() {
    println!("cargo:rerun-if-env-changed=WATER_OTA_BUILD");
    if std::env::var_os("CARGO_FEATURE_OTA").is_some() {
        // 正式版必须另设硬件型号与签名根，不能误用实验板发布渠道。
        assert!(std::env::var_os("CARGO_FEATURE_OTA_LAB").is_some(), "only ota-lab has a signing profile");
        let n = std::env::var("WATER_OTA_BUILD").expect("WATER_OTA_BUILD").parse::<u32>().unwrap();
        assert!((1..=2147483647).contains(&n));
        let dest = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("ota_build.rs");
        std::fs::write(dest, format!(r#"pub const OTA_BUILD: u32 = {n}; pub static OTA_MARKER: &[u8] = b"WATER-S3-OTA-V1:{n:010}!";"#)).unwrap();
    }
    embuild::espidf::sysenv::output();
}
