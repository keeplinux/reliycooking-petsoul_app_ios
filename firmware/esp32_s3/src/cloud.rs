// 实验板仅单向发布。网络队列、校时与重连均不占用本地控制循环。
use crate::{device_config, proto, OTA_BUILD};
use esp_idf_svc::mqtt::client::{
    EspMqttClient, EventPayload, LwtConfiguration, MqttClientConfiguration, MqttProtocolVersion,
    QoS,
};
use esp_idf_svc::sntp::{EspSntp, SntpConf};
use esp_idf_svc::sys::{esp_crt_bundle_attach, esp_timer_get_time};
use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

static AVAILABLE: AtomicBool = AtomicBool::new(false);
static TELEMETRY_DIRTY: AtomicBool = AtomicBool::new(false);
static LATEST_TELEMETRY: Mutex<Option<Value>> = Mutex::new(None);
const URL: &str = "wss://api.silifield.com:443/petsoul-stage/v1/mqtt";

pub fn available(online: bool) {
    AVAILABLE.store(online, Ordering::Release);
}

pub fn publish_telemetry(snapshot: &Value) {
    if let Ok(mut guard) = LATEST_TELEMETRY.try_lock() {
        *guard = Some(snapshot.clone());
        TELEMETRY_DIRTY.store(true, Ordering::Release);
    }
}

fn boot_id() -> String {
    let mut bytes = proto::random_bytes(16);
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    let hex = proto::to_hex(&bytes);
    format!(
        "{}-{}-{}-{}-{}",
        &hex[..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..]
    )
}

fn utc() -> Option<String> {
    let seconds = SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_secs();
    if seconds < 1_767_225_600 {
        return None;
    }
    unsafe {
        let mut parts = std::mem::zeroed();
        let epoch = seconds as esp_idf_svc::sys::time_t;
        if esp_idf_svc::sys::gmtime_r(&epoch, &mut parts).is_null() {
            return None;
        }
        Some(format!(
            "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
            parts.tm_year + 1900,
            parts.tm_mon + 1,
            parts.tm_mday,
            parts.tm_hour,
            parts.tm_min,
            parts.tm_sec
        ))
    }
}

struct Channel {
    boot: String,
    seq: u64,
}

impl Channel {
    fn encode(&mut self, kind: &str, payload: Value, will: bool) -> Vec<u8> {
        self.seq += 1;
        serde_json::to_vec(&json!({
            "schemaVersion":"1.0", "deviceId":device_config::sn(), "bootId":self.boot,
            "seq":self.seq, "ts":if will { None } else { utc() },
            "uptimeMs":unsafe { esp_timer_get_time() } / 1000, "kind":kind, "payload":payload
        }))
        .unwrap()
    }

    fn run(&mut self, password: &str) -> Result<(), esp_idf_svc::sys::EspError> {
        let sn = device_config::sn();
        let base = format!("silifield/v1/devices/{sn}");
        let presence = format!("{base}/presence");
        let will = self.encode("presence", json!({"online":false,"reason":"will"}), true);
        let config = MqttClientConfiguration {
            client_id: Some(sn),
            username: Some(sn),
            password: Some(password),
            protocol_version: Some(MqttProtocolVersion::V3_1_1),
            crt_bundle_attach: Some(esp_crt_bundle_attach),
            skip_cert_common_name_check: false,
            keep_alive_interval: Some(Duration::from_secs(45)),
            network_timeout: Duration::from_secs(10),
            reconnect_timeout: None,
            buffer_size: 4096,
            out_buffer_size: 4096,
            task_stack: 8192,
            lwt: Some(LwtConfiguration {
                topic: &presence,
                payload: &will,
                qos: QoS::AtLeastOnce,
                retain: true,
            }),
            ..Default::default()
        };
        let connected = Arc::new(AtomicBool::new(false));
        let state = connected.clone();
        let mut client = EspMqttClient::new_cb(URL, &config, move |event| match event.payload() {
            EventPayload::Connected(_) => state.store(true, Ordering::Release),
            EventPayload::Disconnected | EventPayload::Error(_) => {
                state.store(false, Ordering::Release)
            }
            _ => (),
        })?;
        let deadline = Instant::now() + Duration::from_secs(20);
        while !connected.load(Ordering::Acquire) {
            if Instant::now() >= deadline || !AVAILABLE.load(Ordering::Acquire) {
                return Ok(());
            }
            thread::sleep(Duration::from_millis(250));
        }
        let caps = self.encode(
            "capabilities",
            json!({
                "firmwareVersion":OTA_BUILD.to_string(),
                "hardwareRevision":if cfg!(feature = "atk") { "water-atk-s3-16-v1" } else { "water-s3-16-v1" },
                "features":{
                    "water":{"supported":false,"limits":{}},
                    "temperature":{"supported":false,"limits":{}},
                    "camera":{"supported":cfg!(feature = "atk"),"limits":{}},
                    "storage":{"supported":cfg!(feature = "atk"),"limits":{}},
                    "rgb":{"supported":true,"limits":{"ledCount":1}},
                    "audio":{"supported":false,"limits":{}}
                },"commands":[]
            }),
            false,
        );
        client.publish(
            &format!("{base}/capabilities"),
            QoS::AtLeastOnce,
            true,
            &caps,
        )?;
        let telemetry_topic = format!("{base}/telemetry");
        let mut next_presence = Instant::now();
        let mut next_telemetry = Instant::now();
        while AVAILABLE.load(Ordering::Acquire) && connected.load(Ordering::Acquire) {
            let now = Instant::now();
            if now >= next_presence {
                let msg = self.encode(
                    "presence",
                    json!({"online":true,"reason":"connected"}),
                    false,
                );
                client.publish(&presence, QoS::AtLeastOnce, true, &msg)?;
                next_presence = now + Duration::from_secs(30);
            }
            if now >= next_telemetry {
                let snap = LATEST_TELEMETRY.lock().ok().and_then(|g| g.clone());
                if let Some(payload) = snap {
                    TELEMETRY_DIRTY.store(false, Ordering::Release);
                    let msg = self.encode("telemetry", payload, false);
                    client.publish(&telemetry_topic, QoS::AtLeastOnce, false, &msg)?;
                    next_telemetry = now + Duration::from_secs(10);
                } else {
                    next_telemetry = now + Duration::from_secs(2);
                }
            }
            thread::sleep(Duration::from_millis(500));
        }
        if connected.load(Ordering::Acquire) {
            let msg = self.encode(
                "presence",
                json!({"online":false,"reason":"shutdown"}),
                false,
            );
            let _ = client.publish(&presence, QoS::AtLeastOnce, true, &msg);
        }
        Ok(())
    }
}

pub fn start() {
    let Some(password) = device_config::cloud_password() else {
        return;
    };
    let result = thread::Builder::new()
        .name("water-cloud".into())
        .stack_size(12288)
        .spawn(move || {
            while !AVAILABLE.load(Ordering::Acquire) {
                thread::sleep(Duration::from_secs(1));
            }
            let conf = SntpConf {
                servers: ["ntp.aliyun.com"],
                ..Default::default()
            };
            let Ok(_clock) = EspSntp::new(&conf) else {
                return;
            };
            let mut channel = Channel {
                boot: boot_id(),
                seq: 0,
            };
            let mut delay = 5;
            loop {
                if AVAILABLE.load(Ordering::Acquire) && utc().is_some() {
                    let start = Instant::now();
                    let _ = channel.run(&password);
                    if start.elapsed() > Duration::from_secs(60) {
                        delay = 5;
                    }
                    thread::sleep(Duration::from_secs(
                        delay + (proto::random_bytes(1)[0] % 4) as u64,
                    ));
                    delay = (delay * 2).min(120);
                } else {
                    thread::sleep(Duration::from_secs(1));
                }
            }
        });
    if result.is_err() {
        println!("[WARN] 云连接暂不可用");
    }
}
