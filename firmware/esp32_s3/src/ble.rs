//! BLE GATT：配网（与 App 现有协议一致）与远程控制。
//!
//! 配网沿用 App 的四个特征，App 无需改动即可扫码连接；控制与状态使用新增的
//! CONTROL / STATE 特征，沿用同一套二维码密钥、每次连接重新生成的 challenge 与
//! AES-256-GCM 信封。密钥与凭据不写日志。

use crate::device_config::{key_hex, DEVICE_PRODUCT, sn};
use crate::proto::{frames, from_hex, open, random_bytes, seal, to_hex, FrameBuffer};
use esp32_nimble::utilities::mutex::Mutex as NimbleMutex;
use esp32_nimble::{uuid128, BLEAdvertisementData, BLECharacteristic, BLEDevice, NimbleProperties};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender, SyncSender, TrySendError};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::sleep;
use std::time::Duration;

/// 主循环可执行的远程动作。
pub enum Action {
    Pump { seconds: u32 },
    Flow { on: bool },
    Drain { open: bool },
    Light { mode: String },
    /// 一键换水：先排水，排水结束后自动补水。
    Exchange { drain_seconds: u32, fill_seconds: u32 },
    /// 扫描附近 2.4GHz WiFi，结果经 STATE 特征加密回传。
    WifiScan,
    /// 传感器与饮水量仿真开关；关闭后由真实传感器接管。
    Sim { on: bool },
    /// 列出设备内存里保留的监控照片。
    PhotoList,
    /// 取一张照片的第 index 段；不带 id 时先抓拍一张新的。
    Photo { id: Option<u32>, index: u32 },
    Status,
}

/// 交给主循环的命令；外设只由主循环操作，BLE 回调只入队。
pub enum Command {
    #[cfg(feature = "ota")]
    Upgrade(crate::ota::Request),
    Provision {
        request_id: String,
        ssid: String,
        password: String,
    },
    Control {
        request_id: String,
        action: Action,
        reply: Option<crate::lan::Reply>,
    },
}

struct Session {
    challenge: String,
    config_used: bool,
    config_frames: FrameBuffer,
    control_frames: FrameBuffer,
    recent: Vec<String>,
}

static SESSION: Mutex<Option<Session>> = Mutex::new(None);
static BLE_STARTED: AtomicBool = AtomicBool::new(false);

/// 高速视频流期间暂停 BLE 广播，释放 2.4GHz 射频共存时间片给 Wi-Fi。
pub fn pause_advertising() {
    if !BLE_STARTED.load(Ordering::Relaxed) {
        return;
    }
    let device = BLEDevice::take();
    if device.get_server().connected_count() > 0 {
        return;
    }
    let advertising = device.get_advertising();
    let adv = advertising.lock();
    if adv.is_advertising() {
        let _ = adv.stop();
    }
}

/// 视频流结束后恢复 BLE 广播（若当前未连接）。
pub fn resume_advertising() {
    if !BLE_STARTED.load(Ordering::Relaxed) {
        return;
    }
    let device = BLEDevice::take();
    if device.get_server().connected_count() > 0 {
        return;
    }
    let advertising = device.get_advertising();
    let mut adv = advertising.lock();
    if !adv.is_advertising() {
        let _ = adv.start();
    }
}
static SENDER: Mutex<Option<Sender<Command>>> = Mutex::new(None);
static KEY: OnceLock<[u8; 32]> = OnceLock::new();
static INFO: OnceLock<Arc<NimbleMutex<BLECharacteristic>>> = OnceLock::new();
static STATUS: OnceLock<Arc<NimbleMutex<BLECharacteristic>>> = OnceLock::new();
static STATE: OnceLock<Arc<NimbleMutex<BLECharacteristic>>> = OnceLock::new();

/// 分片通知之间的间隔，避免连续 notify 丢包。
const NOTIFY_GAP: Duration = Duration::from_millis(15);
/// 控制指令重放窗口：同一连接内重复的 requestId 直接忽略。
const REPLAY_WINDOW: usize = 16;
/// 通知队列容量。
const OUTBOX_CAPACITY: usize = 16;
/// 一次性回执在队列满时的重试次数与间隔（合计约 3 秒）。
const ENQUEUE_RETRIES: u32 = 150;
const ENQUEUE_RETRY_MS: u64 = 20;

/// 解析设备密钥；格式不对时返回 None，由 start() 停用蓝牙，而不是在回调里 panic 造成重启循环。
pub(crate) fn load_key() -> Option<[u8; 32]> {
    let bytes = from_hex(key_hex())?;
    if bytes.len() != 32 {
        return None;
    }
    let mut out = [0u8; 32];
    out.copy_from_slice(&bytes);
    Some(out)
}

fn key() -> &'static [u8; 32] {
    KEY.get().expect("设备密钥已在 start() 中校验")
}

/// 待发送的加密通知。主循环只入队，加密与分片发送由通知线程完成；
/// 否则一次状态发布（约 24 帧、每帧间隔 15 毫秒）会阻塞主循环，让所有计时变慢。
enum Outbound {
    Provision {
        challenge: String,
        request_id: String,
        ssid: String,
        ok: bool,
        ip: Option<String>,
        error: Option<String>,
    },
    State {
        challenge: String,
        state: Value,
        ack: Option<String>,
        error: Option<String>,
    },
    /// WiFi 扫描结果：单独一条通知且不带状态，避免超出 2048 字节上限。
    Scan {
        challenge: String,
        request_id: String,
        networks: Value,
        error: Option<String>,
    },
    /// 照片清单或照片分段：与状态通知同一 AAD（`:state`），App 按 requestId 匹配。
    Reply {
        challenge: String,
        request_id: String,
        field: &'static str,
        value: Value,
        error: Option<String>,
    },
}

static OUTBOX: Mutex<Option<SyncSender<Outbound>>> = Mutex::new(None);

/// 入队。状态心跳丢一帧没关系，下一轮会重发；但回执、扫描结果和照片分段只发一次，
/// 队列满时等几轮再试，避免 App 一直等到超时。重试期间主循环会短暂停顿，
/// 只有通知线程长时间卡住时才会发生。
fn enqueue(message: Outbound) {
    let one_shot = matches!(
        &message,
        Outbound::Reply { .. }
            | Outbound::Provision { .. }
            | Outbound::Scan { .. }
            | Outbound::State { ack: Some(_), .. }
    );
    let mut message = message;
    for attempt in 0..=ENQUEUE_RETRIES {
        let result = match OUTBOX.lock().unwrap().as_ref() {
            Some(sender) => sender.try_send(message),
            None => return,
        };
        match result {
            Ok(()) => return,
            Err(TrySendError::Full(returned)) => {
                message = returned;
                if !one_shot || attempt == ENQUEUE_RETRIES {
                    return;
                }
            }
            Err(TrySendError::Disconnected(_)) => return,
        }
        sleep(Duration::from_millis(ENQUEUE_RETRY_MS));
    }
}

fn notify_worker(receiver: Receiver<Outbound>) {
    while let Ok(message) = receiver.recv() {
        match message {
            Outbound::Provision {
                challenge,
                request_id,
                ssid,
                ok,
                ip,
                error,
            } => {
                let aad = format!("{}:{}:response", sn(), challenge);
                let mut payload = json!({
                    "requestId": request_id,
                    "status": if ok { "connected" } else { "failed" },
                    "ssid": ssid,
                });
                if let Some(ip) = ip {
                    payload["ip"] = json!(ip);
                }
                if let Some(error) = error {
                    payload["error"] = json!(error);
                }
                if let Ok(raw) = seal(key(), &aad, &payload) {
                    notify(&STATUS, &raw);
                }
            }
            Outbound::State {
                challenge,
                state,
                ack,
                error,
            } => {
                let aad = format!("{}:{}:state", sn(), challenge);
                let payload = json!({ "v": 1, "state": state, "ack": ack, "error": error });
                if let Ok(raw) = seal(key(), &aad, &payload) {
                    notify(&STATE, &raw);
                }
            }
            Outbound::Scan {
                challenge,
                request_id,
                networks,
                error,
            } => {
                let aad = format!("{}:{}:state", sn(), challenge);
                let payload = json!({
                    "v": 1,
                    "scan": { "requestId": request_id, "networks": networks, "error": error },
                });
                if let Ok(raw) = seal(key(), &aad, &payload) {
                    notify(&STATE, &raw);
                }
            }
            Outbound::Reply {
                challenge,
                request_id,
                field,
                value,
                error,
            } => {
                let aad = format!("{}:{}:state", sn(), challenge);
                let mut payload = json!({ "v": 1, "ack": request_id, "error": error });
                payload[field] = value;
                if let Ok(raw) = seal(key(), &aad, &payload) {
                    notify(&STATE, &raw);
                }
            }
        }
    }
}

fn send(command: Command) {
    if let Some(sender) = SENDER.lock().unwrap().as_ref() {
        let _ = sender.send(command);
    }
}

/// 每次连接生成新的 challenge，并刷新 INFO 特征。
fn new_session() {
    let challenge = to_hex(&random_bytes(16));
    let info = json!({
        "v": 1,
        "sn": sn(),
        "productId": DEVICE_PRODUCT,
        "challenge": challenge,
    });
    if let Some(characteristic) = INFO.get() {
        characteristic.lock().set_value(info.to_string().as_bytes());
    }
    *SESSION.lock().unwrap() = Some(Session {
        challenge,
        config_used: false,
        config_frames: FrameBuffer::new(),
        control_frames: FrameBuffer::new(),
        recent: Vec::new(),
    });
}

fn on_config_write(packet: &[u8]) {
    let mut guard = SESSION.lock().unwrap();
    let Some(session) = guard.as_mut() else {
        return;
    };
    // 一次连接只接受一次配网写入，防止重放。
    if session.config_used {
        return;
    }
    let raw = match session.config_frames.push(packet) {
        Ok(Some(raw)) => raw,
        _ => return,
    };
    let aad = format!("{}:{}:request", sn(), session.challenge);
    let Ok(value) = open(key(), &aad, &raw) else {
        return;
    };
    let (Some(request_id), Some(ssid), Some(password)) = (
        value.get("requestId").and_then(Value::as_str),
        value.get("ssid").and_then(Value::as_str),
        value.get("password").and_then(Value::as_str),
    ) else {
        return;
    };
    if request_id.is_empty() || request_id.len() > 64 {
        return;
    }
    if ssid.is_empty() || ssid.contains('\0') || ssid.as_bytes().len() > 32 {
        return;
    }
    if password.contains('\0') || password.as_bytes().len() < 8 || password.as_bytes().len() > 63 {
        return;
    }
    session.config_used = true;
    let command = Command::Provision {
        request_id: request_id.to_string(),
        ssid: ssid.to_string(),
        password: password.to_string(),
    };
    drop(guard);
    send(command);
}

pub(crate) fn parse_action(value: &Value) -> Option<Action> {
    match value.get("action")?.as_str()? {
        "pump" => {
            let seconds = value.get("seconds").and_then(Value::as_u64).unwrap_or(10) as u32;
            Some(Action::Pump {
                seconds: seconds.clamp(1, 60),
            })
        }
        "flow" => Some(Action::Flow {
            on: value.get("on").and_then(Value::as_bool)?,
        }),
        "drain" => Some(Action::Drain {
            open: value.get("open").and_then(Value::as_bool)?,
        }),
        "light" => Some(Action::Light {
            mode: value.get("mode").and_then(Value::as_str)?.to_string(),
        }),
        "exchange" => {
            let drain = value.get("drainSeconds").and_then(Value::as_u64).unwrap_or(60) as u32;
            let fill = value.get("fillSeconds").and_then(Value::as_u64).unwrap_or(20) as u32;
            Some(Action::Exchange {
                drain_seconds: drain.clamp(5, 120),
                fill_seconds: fill.clamp(1, 60),
            })
        }
        "wifiScan" => Some(Action::WifiScan),
        "sim" => Some(Action::Sim {
            on: value.get("on").and_then(Value::as_bool)?,
        }),
        "photoList" => Some(Action::PhotoList),
        "photo" => {
            // 编号或分段号格式不对就整条拒绝：当成「没给编号」会误抓一张新照片。
            let id = match value.get("id") {
                None => None,
                Some(raw) => Some(raw.as_u64()?.min(u32::MAX as u64) as u32),
            };
            let index = match value.get("index") {
                None => 0,
                Some(raw) => u32::try_from(raw.as_u64()?).ok()?,
            };
            if index >= 328 || (id.is_none() && index != 0) { return None; }
            Some(Action::Photo { id, index })
        }
        "status" => Some(Action::Status),
        _ => None,
    }
}

fn on_control_write(packet: &[u8]) {
    let mut guard = SESSION.lock().unwrap();
    let Some(session) = guard.as_mut() else {
        return;
    };
    let raw = match session.control_frames.push(packet) {
        Ok(Some(raw)) => raw,
        _ => return,
    };
    let aad = format!("{}:{}:control", sn(), session.challenge);
    let Ok(value) = open(key(), &aad, &raw) else {
        return;
    };
    let Some(request_id) = value.get("requestId").and_then(Value::as_str) else {
        return;
    };
    if request_id.is_empty() || request_id.len() > 64 || session.recent.iter().any(|id| id == request_id) {
        return;
    }
    let Some(action) = parse_action(&value) else {
        return;
    };
    session.recent.push(request_id.to_string());
    if session.recent.len() > REPLAY_WINDOW {
        session.recent.remove(0);
    }
    let command = Command::Control {
        request_id: request_id.to_string(),
        action,
        reply: None,
    };
    drop(guard);
    send(command);
}

fn notify(slot: &OnceLock<Arc<NimbleMutex<BLECharacteristic>>>, raw: &str) {
    let Some(characteristic) = slot.get() else {
        return;
    };
    for packet in frames(raw) {
        let mut guard = characteristic.lock();
        guard.set_value(&packet);
        guard.notify();
        drop(guard);
        sleep(NOTIFY_GAP);
    }
}

/// 配网回执：字段与 App 的校验一致（requestId、ssid、status、ip）。
pub fn respond_provision(request_id: &str, ssid: &str, ok: bool, ip: Option<&str>, error: Option<&str>) {
    let challenge = {
        let guard = SESSION.lock().unwrap();
        let Some(session) = guard.as_ref() else {
            return;
        };
        session.challenge.clone()
    };
    enqueue(Outbound::Provision {
        challenge,
        request_id: request_id.to_string(),
        ssid: ssid.to_string(),
        ok,
        ip: ip.map(str::to_string),
        error: error.map(str::to_string),
    });
}

/// 状态上报：可带 ack（控制指令回执）或 error（指令被拒绝的原因）。
pub fn publish_state(state: &Value, ack: Option<&str>, error: Option<&str>) {
    let challenge = {
        let guard = SESSION.lock().unwrap();
        let Some(session) = guard.as_ref() else {
            return;
        };
        session.challenge.clone()
    };
    enqueue(Outbound::State {
        challenge,
        state: state.clone(),
        ack: ack.map(str::to_string),
        error: error.map(str::to_string),
    });
}

/// WiFi 扫描结果：与状态通知同一 AAD（`:state`），App 按 requestId 匹配。
pub fn publish_scan(request_id: &str, networks: Value, error: Option<&str>) {
    let challenge = {
        let guard = SESSION.lock().unwrap();
        let Some(session) = guard.as_ref() else {
            return;
        };
        session.challenge.clone()
    };
    enqueue(Outbound::Scan {
        challenge,
        request_id: request_id.to_string(),
        networks,
        error: error.map(str::to_string),
    });
}

/// 照片清单或照片分段：与状态通知同一 AAD（`:state`），App 按 requestId 匹配。
pub fn publish_reply(request_id: &str, field: &'static str, value: Value, error: Option<&str>) {
    let challenge = {
        let guard = SESSION.lock().unwrap();
        let Some(session) = guard.as_ref() else {
            return;
        };
        session.challenge.clone()
    };
    enqueue(Outbound::Reply {
        challenge,
        request_id: request_id.to_string(),
        field,
        value,
        error: error.map(str::to_string),
    });
}

/// 启动 GATT 服务并开始广播。设备名格式 SF-<SN>，供 App 扫码后自动匹配。
pub fn start(sender: Sender<Command>) -> bool {
    match load_key() {
        Some(bytes) => {
            let _ = KEY.set(bytes);
        }
        None => {
            println!("[ERROR] 设备密钥格式错误（需 64 位十六进制），蓝牙已停用");
            return false;
        }
    }
    *SENDER.lock().unwrap() = Some(sender);

    let mut healthy = true;
    let (outbox, receiver) = mpsc::sync_channel::<Outbound>(OUTBOX_CAPACITY);
    *OUTBOX.lock().unwrap() = Some(outbox);
    if let Err(error) = std::thread::Builder::new()
        .name("ble-notify".to_string())
        .stack_size(8192)
        .spawn(move || notify_worker(receiver))
    {
        healthy = false;
        println!("[ERROR] 蓝牙通知线程启动失败: {error:?}");
    }

    let device = BLEDevice::take();
    let name = format!("SF-{}", sn());
    let _ = BLEDevice::set_device_name(&name);

    let server = device.get_server();
    server.advertise_on_disconnect(true);
    server.on_connect(|_server, _desc| new_session());
    server.on_disconnect(|_desc, _reason| {
        *SESSION.lock().unwrap() = None;
    });

    let service = server.create_service(uuid128!("28a00001-8c31-4a3b-9d61-425350455431"));
    let info = service
        .lock()
        .create_characteristic(uuid128!("28a00002-8c31-4a3b-9d61-425350455431"), NimbleProperties::READ);
    let config = service
        .lock()
        .create_characteristic(uuid128!("28a00003-8c31-4a3b-9d61-425350455431"), NimbleProperties::WRITE);
    let status = service
        .lock()
        .create_characteristic(uuid128!("28a00004-8c31-4a3b-9d61-425350455431"), NimbleProperties::NOTIFY);
    let control = service
        .lock()
        .create_characteristic(uuid128!("28a00005-8c31-4a3b-9d61-425350455431"), NimbleProperties::WRITE);
    let state = service
        .lock()
        .create_characteristic(uuid128!("28a00006-8c31-4a3b-9d61-425350455431"), NimbleProperties::NOTIFY);

    let _ = INFO.set(info);
    let _ = STATUS.set(status);
    let _ = STATE.set(state);

    config.lock().on_write(|args| on_config_write(args.recv_data()));
    control.lock().on_write(|args| on_control_write(args.recv_data()));

    new_session();

    if let Err(error) = server.start() {
        healthy = false;
        println!("[ERROR] BLE 服务启动失败: {error:?}");
    }

    let mut advertisement = BLEAdvertisementData::new();
    advertisement
        .name(&name)
        .add_service_uuid(uuid128!("28a00001-8c31-4a3b-9d61-425350455431"));
    let advertising = device.get_advertising();
    let mut guard = advertising.lock();
    // 200ms~300ms 广播间隔（单位 0.625ms）：App 依然秒发现，大幅减少 2.4GHz Wi-Fi/BLE 共存切换
    guard.min_interval(320).max_interval(480);
    if let Err(error) = guard.set_data(&mut advertisement) {
        healthy = false;
        println!("[ERROR] 广播数据设置失败: {error:?}");
    }
    if let Err(error) = guard.start() {
        healthy = false;
        println!("[ERROR] 广播启动失败: {error:?}");
    }
    drop(guard);
    BLE_STARTED.store(true, Ordering::Relaxed);

    println!("[INFO] 蓝牙配网与控制已启动：{name}");
    healthy
}
