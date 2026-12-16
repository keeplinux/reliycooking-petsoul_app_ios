//! 一条 TCP 连接只处理一条经过认证的控制命令，配网仍走 BLE。
use crate::ble::{self, Action, Command};
use crate::device_config::sn;
use crate::proto::{open, random_bytes, seal, to_hex, MAX_MESSAGE};
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc::{self, Sender, SyncSender};
use std::thread;
use std::time::{Duration, Instant};

const PORT: u16 = 42831;
const IO_TIMEOUT: Duration = Duration::from_secs(3);
const EXEC_TIMEOUT: Duration = Duration::from_secs(4);

// 由命令自带独立回执通道，相同 requestId 或超时断开也不会串到下一连接。
pub struct Reply {
    until: Instant,
    tx: SyncSender<Value>,
}

impl Reply {
    pub fn expired(&self) -> bool {
        Instant::now() >= self.until
    }

    pub fn send(self, id: &str, field: &str, value: Value, error: Option<&str>) {
        let mut payload = json!({"v":1, "ack":id, "error":error});
        payload[field] = value;
        let _ = self.tx.try_send(payload);
    }
}

pub fn publish_reply(
    reply: Option<Reply>,
    id: &str,
    field: &'static str,
    value: Value,
    error: Option<&str>,
) {
    match reply {
        Some(reply) => reply.send(id, field, value, error),
        None => ble::publish_reply(id, field, value, error),
    }
}

fn read_line(socket: &mut TcpStream) -> Option<String> {
    let deadline = Instant::now() + IO_TIMEOUT;
    let mut data = Vec::new();
    let mut chunk = [0u8; 256];
    loop {
        let remaining = deadline.checked_duration_since(Instant::now())?;
        if remaining.as_millis() == 0 {
            return None;
        }
        socket.set_read_timeout(Some(remaining)).ok()?;
        let size = socket.read(&mut chunk).ok()?;
        if size == 0 {
            return None;
        }
        let end = chunk[..size].iter().position(|byte| *byte == b'\n');
        let len = end.unwrap_or(size);
        if data.len() + len > MAX_MESSAGE {
            return None;
        }
        data.extend_from_slice(&chunk[..len]);
        if end.is_some() {
            return String::from_utf8(data).ok();
        }
    }
}

fn handle(mut socket: TcpStream, key: &[u8; 32], sender: &Sender<Command>) -> Option<()> {
    socket.set_write_timeout(Some(IO_TIMEOUT)).ok()?;
    let challenge = to_hex(&random_bytes(16));
    socket.write_all(format!("{challenge}\n").as_bytes()).ok()?;
    let raw = read_line(&mut socket)?;
    let aad = format!("{}:{challenge}:lan-control", sn());
    let value = open(key, &aad, &raw).ok()?;
    let id = value.get("requestId")?.as_str()?;
    if id.is_empty() || id.len() > 64 {
        return None;
    }
    let action = ble::parse_action(&value)?;
    if matches!(action, Action::WifiScan) {
        return None;
    }
    // 新抓拍含相机预热和 SD 同步读回。保留 iOS 9 秒超时前的网络余量。
    let timeout = if cfg!(feature = "atk") && matches!(action, Action::Photo { id: None, .. }) {
        Duration::from_secs(7)
    } else {
        EXEC_TIMEOUT
    };
    let (tx, rx) = mpsc::sync_channel(1);
    sender
        .send(Command::Control {
            request_id: id.to_owned(),
            action,
            reply: Some(Reply {
                until: Instant::now() + timeout,
                tx,
            }),
        })
        .ok()?;
    let response = rx.recv_timeout(timeout).ok()?;
    let aad = format!("{}:{challenge}:lan-state", sn());
    let mut raw = seal(key, &aad, &response).ok()?;
    if raw.len() > 8192 {
        return None;
    }
    raw.push('\n');
    socket.write_all(raw.as_bytes()).ok()
}

pub fn start(sender: Sender<Command>) -> bool {
    let Some(key) = ble::load_key() else {
        return false;
    };
    #[cfg(feature = "ota")]
    let (ready, listening) = mpsc::sync_channel(1);
    let worker = thread::Builder::new()
        .name("water-lan".into())
        .stack_size(16384);
    if worker
        .spawn(move || loop {
            if let Ok(listener) = TcpListener::bind(("0.0.0.0", PORT)) {
                #[cfg(feature = "ota")]
                let _ = ready.try_send(());
                while let Ok((socket, _)) = listener.accept() {
                    let _ = handle(socket, &key, &sender);
                }
            }
            thread::sleep(Duration::from_secs(2));
        })
        .is_err()
    {
        println!("[WARN] 局域网控制线程启动失败");
        return false;
    }
    #[cfg(feature = "ota")]
    if listening.recv_timeout(Duration::from_secs(3)).is_err() {
        return false;
    }
    true
}
