//! 仅适用于未接水路的仿真板。控制连接只查状态，升级连接独占写入。
use crate::ble::{load_key, Command};
use crate::device_config::sn;
use crate::proto::{from_hex, random_bytes, to_hex};
use crate::{DeviceState, OTA_BUILD};
use aes_gcm::{
    aead::{AeadInPlace, KeyInit},
    Aes256Gcm, Nonce, Tag,
};
use esp_idf_sys::*;
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Weak};
use std::thread;
use std::time::{Duration, Instant};

#[cfg(feature = "atk")]
const BOARD: &str = "water-atk-s3-16-v1";
#[cfg(not(feature = "atk"))]
const BOARD: &str = "water-s3-16-v1";
const SLOT_SIZE: usize = 5 * 1024 * 1024;
const CHUNK: usize = 4096;
const TIMEOUT: Duration = Duration::from_secs(10);
const PUBLIC: &str = include_str!("../ota-public.hex");
type Result<T> = std::result::Result<T, &'static str>;
static CONFIRMED: AtomicBool = AtomicBool::new(false);
static BUSY: AtomicBool = AtomicBool::new(false);

pub fn is_busy() -> bool {
    BUSY.load(Ordering::Acquire)
}

fn boot_state() -> Option<esp_ota_img_states_t> {
    let mut state = 0;
    unsafe {
        let running = esp_ota_get_running_partition();
        let next = esp_ota_get_next_update_partition(running);
        let (a, b) = (running.as_ref()?, next.as_ref()?);
        if !matches!(
            (a.address, b.address),
            (0x320000, 0x820000) | (0x820000, 0x320000)
        ) || a.size as usize != SLOT_SIZE
            || b.size as usize != SLOT_SIZE
            || esp_ota_get_state_partition(running, &mut state) != 0
        {
            return None;
        }
    }
    Some(state)
}

fn rollback() -> ! {
    unsafe {
        esp_ota_mark_app_invalid_rollback_and_reboot();
        esp_restart()
    }
}

pub fn watch_boot() {
    if boot_state() == Some(esp_ota_img_states_t_ESP_OTA_IMG_PENDING_VERIFY) {
        if thread::Builder::new()
            .name("ota-boot".into())
            .stack_size(4096)
            .spawn(|| {
                thread::sleep(Duration::from_secs(45));
                if !CONFIRMED.load(Ordering::Acquire) {
                    rollback();
                }
            })
            .is_err()
        {
            rollback();
        }
    }
}

// 首轮进入主循环后确认，Wi-Fi 路由器暂时离线不触发回退。
pub fn confirm(healthy: bool, profile_ok: impl FnOnce() -> bool) {
    if boot_state() == Some(esp_ota_img_states_t_ESP_OTA_IMG_PENDING_VERIFY) {
        // 无线更新一定在已配网设备上进行。USB 初始化的 VALID 基线允许无配网信息。
        if !healthy || !profile_ok() || unsafe { esp_ota_mark_app_valid_cancel_rollback() } != 0 {
            rollback();
        }
    }
    CONFIRMED.store(
        healthy && boot_state() == Some(esp_ota_img_states_t_ESP_OTA_IMG_VALID),
        Ordering::Release,
    );
}

#[derive(Default)]
pub struct Gate(Weak<AtomicBool>);

pub type Request = mpsc::SyncSender<Result<Arc<AtomicBool>>>;

impl Gate {
    pub fn locked(&self) -> bool {
        self.0.strong_count() > 0
    }

    pub fn cancel(&self) {
        if let Some(permit) = self.0.upgrade() {
            permit.store(false, Ordering::Release);
        }
    }

    pub fn ready(&self, state: &DeviceState, simulated: bool, alarm: bool) -> bool {
        CONFIRMED.load(Ordering::Acquire)
            && simulated
            && !alarm
            && !self.locked()
            && state.wifi_ip.is_some()
            && state.pump_ticks == 0
            && state.drain_ticks == 0
            && !state.drain_open
            && state.exchange.is_none()
    }

    pub fn grant(&mut self, request: Request) {
        // 所有错误路径自动 drop 最后一个强引用，超时的请求也不会留下锁。
        let permit = Arc::new(AtomicBool::new(true));
        self.0 = Arc::downgrade(&permit);
        let _ = request.send(Ok(permit));
    }

    pub fn status(&self, state: &DeviceState, simulated: bool, alarm: bool) -> Value {
        json!({"board":BOARD, "build":OTA_BUILD, "confirmed":CONFIRMED.load(Ordering::Acquire),
               "ready":self.ready(state, simulated, alarm)})
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Header {
    v: u32,
    board: String,
    build: u32,
    size: usize,
    sha256: String,
    signature: String,
}

impl Header {
    fn verify(bytes: &[u8]) -> Result<Self> {
        if bytes.len() > 1024 || !bytes.is_ascii() || bytes.contains(&b'\n') {
            return Err("INVALID");
        }
        let h: Self = serde_json::from_slice(bytes).map_err(|_| "INVALID")?;
        if h.v != 1
            || h.board != BOARD
            || !(1..=SLOT_SIZE).contains(&h.size)
            || h.sha256.len() != 64
            || h.signature.len() > 144
            || h.sha256
                .bytes()
                .chain(h.signature.bytes())
                .any(|c| !c.is_ascii_hexdigit() || c.is_ascii_uppercase())
        {
            return Err("INVALID");
        }
        if h.build <= OTA_BUILD || h.build > i32::MAX as u32 {
            return Err("VERSION");
        }
        let input = format!(
            "WATER-OTA-1\n{BOARD}\n{}\n{}\n{}\n",
            h.build, h.size, h.sha256
        );
        let sig = from_hex(&h.signature).ok_or("INVALID")?;
        // X9.63 非压缩点封装成 P-256 SubjectPublicKeyInfo。
        let point = from_hex(PUBLIC.trim())
            .filter(|p| p.len() == 65 && p[0] == 4)
            .ok_or("UNAVAILABLE")?;
        let mut der = from_hex("3059301306072a8648ce3d020106082a8648ce3d030107034200").unwrap();
        der.extend(point);
        let mut digest = [0u8; 32];
        unsafe {
            let md = mbedtls_md_info_from_type(mbedtls_md_type_t_MBEDTLS_MD_SHA256);
            let mut key = std::mem::zeroed();
            mbedtls_pk_init(&mut key);
            let valid = !md.is_null()
                && mbedtls_md(md, input.as_ptr(), input.len(), digest.as_mut_ptr()) == 0
                && mbedtls_pk_parse_public_key(&mut key, der.as_ptr(), der.len()) == 0
                && mbedtls_pk_verify(
                    &mut key,
                    mbedtls_md_type_t_MBEDTLS_MD_SHA256,
                    digest.as_ptr(),
                    digest.len(),
                    sig.as_ptr(),
                    sig.len(),
                ) == 0;
            mbedtls_pk_free(&mut key);
            if !valid {
                return Err("VERIFY");
            }
        }
        Ok(h)
    }
}

struct Update {
    target: *const esp_partition_t,
    handle: Option<esp_ota_handle_t>,
    permit: Arc<AtomicBool>,
}

impl Drop for Update {
    fn drop(&mut self) {
        if let Some(handle) = self.handle.take() {
            unsafe {
                esp_ota_abort(handle);
            }
        }
    }
}

impl Update {
    fn begin(sender: &mpsc::Sender<Command>) -> Result<Self> {
        let (tx, rx) = mpsc::sync_channel(1);
        sender
            .send(Command::Upgrade(tx))
            .map_err(|_| "UNAVAILABLE")?;
        let permit = rx
            .recv_timeout(Duration::from_secs(3))
            .map_err(|_| "BUSY")??;
        let mut handle = 0;
        unsafe {
            let target = esp_ota_get_next_update_partition(std::ptr::null());
            if target.is_null()
                || esp_ota_begin(target, OTA_WITH_SEQUENTIAL_WRITES as usize, &mut handle) != 0
            {
                return Err("WRITE");
            }
            Ok(Self {
                target,
                handle: Some(handle),
                permit,
            })
        }
    }

    fn check(&self) -> Result<()> {
        self.permit
            .load(Ordering::Acquire)
            .then_some(())
            .ok_or("BUSY")
    }

    fn write(&mut self, bytes: &[u8]) -> Result<()> {
        self.check()?;
        if unsafe { esp_ota_write(self.handle.unwrap(), bytes.as_ptr().cast(), bytes.len()) } != 0 {
            return Err("WRITE");
        }
        Ok(())
    }

    fn commit(&mut self, header: &Header, scratch: &mut [u8]) -> Result<()> {
        self.check()?;
        if unsafe { esp_ota_end(self.handle.take().unwrap()) } != 0 {
            return Err("VERIFY");
        }
        // 从非运行分区回读签名所覆盖的精确长度。IDF 镜像内部摘要不等于整包摘要。
        let mut digest = [0u8; 32];
        unsafe {
            let md = mbedtls_md_info_from_type(mbedtls_md_type_t_MBEDTLS_MD_SHA256);
            let mut ctx = std::mem::zeroed();
            mbedtls_md_init(&mut ctx);
            let mut valid = !md.is_null()
                && mbedtls_md_setup(&mut ctx, md, 0) == 0
                && mbedtls_md_starts(&mut ctx) == 0;
            for offset in (0..header.size).step_by(CHUNK) {
                let len = CHUNK.min(header.size - offset);
                valid = valid
                    && esp_partition_read(self.target, offset, scratch.as_mut_ptr().cast(), len)
                        == 0
                    && mbedtls_md_update(&mut ctx, scratch.as_ptr(), len) == 0;
                if !valid {
                    break;
                }
            }
            valid = valid && mbedtls_md_finish(&mut ctx, digest.as_mut_ptr()) == 0;
            mbedtls_md_free(&mut ctx);
            if !valid || to_hex(&digest) != header.sha256 {
                return Err("VERIFY");
            }
            self.check()?;
            if esp_ota_set_boot_partition(self.target) != 0 {
                return Err("WRITE");
            }
        }
        Ok(())
    }
}

struct Session {
    socket: TcpStream,
    cipher: Aes256Gcm,
    challenge: String,
    seq: u32,
}

impl Session {
    fn read(&mut self, mut buffer: &mut [u8], deadline: Instant) -> Option<()> {
        while !buffer.is_empty() {
            let remaining = deadline.checked_duration_since(Instant::now())?;
            self.socket.set_read_timeout(Some(remaining)).ok()?;
            let n = self.socket.read(buffer).ok()?;
            if n == 0 {
                return None;
            }
            buffer = &mut buffer[n..];
        }
        Some(())
    }

    fn receive<'a>(&mut self, buffer: &'a mut [u8]) -> Option<&'a [u8]> {
        let deadline = Instant::now() + TIMEOUT;
        let mut prefix = [0; 4];
        self.read(&mut prefix, deadline)?;
        let len = u32::from_be_bytes(prefix) as usize;
        if !(29..=buffer.len()).contains(&len) {
            return None;
        }
        let frame = &mut buffer[..len];
        self.read(frame, deadline)?;
        let (nonce, rest) = frame.split_at_mut(12);
        let (data, tag) = rest.split_at_mut(len - 28);
        let aad = format!("{}:{}:ota-in:{}", sn(), self.challenge, self.seq);
        self.cipher
            .decrypt_in_place_detached(
                Nonce::from_slice(nonce),
                aad.as_bytes(),
                data,
                Tag::from_slice(tag),
            )
            .ok()?;
        Some(data)
    }

    fn reply(&mut self, result: Result<usize>) -> Option<()> {
        let mut message = match result {
            Ok(n) => format!(r#"{{"ok":true,"offset":{n}}}"#),
            Err(error) => format!(r#"{{"ok":false,"error":"{error}"}}"#),
        }
        .into_bytes();
        let nonce = random_bytes(12);
        let aad = format!("{}:{}:ota-out:{}", sn(), self.challenge, self.seq);
        self.cipher
            .encrypt_in_place(Nonce::from_slice(&nonce), aad.as_bytes(), &mut message)
            .ok()?;
        let mut frame = ((message.len() + 12) as u32).to_be_bytes().to_vec();
        frame.extend(nonce);
        frame.extend(message);
        self.socket.write_all(&frame).ok()?;
        self.seq += 1;
        Some(())
    }

    fn transfer(&mut self, sender: &mpsc::Sender<Command>) -> Option<()> {
        self.socket.set_write_timeout(Some(TIMEOUT)).ok()?;
        self.socket.set_nodelay(true).ok()?;
        self.socket
            .write_all(format!("{}\n", self.challenge).as_bytes())
            .ok()?;
        let mut buffer = vec![0; CHUNK + 28];
        let header = match Header::verify(self.receive(&mut buffer)?) {
            Ok(h) => h,
            Err(e) => return self.reply(Err(e)),
        };
        let mut update = match Update::begin(sender) {
            Ok(u) => u,
            Err(e) => return self.reply(Err(e)),
        };
        let mut offset = 0;
        self.reply(Ok(offset))?;
        while offset < header.size {
            let data = self.receive(&mut buffer)?;
            if data.len() != CHUNK.min(header.size - offset) {
                return self.reply(Err("INVALID"));
            }
            if let Err(e) = update.write(data) {
                return self.reply(Err(e));
            }
            offset += data.len();
            self.reply(Ok(offset))?;
        }
        if self.receive(&mut buffer)? != b"COMMIT" {
            return self.reply(Err("INVALID"));
        }
        if let Err(e) = update.commit(&header, &mut buffer) {
            return self.reply(Err(e));
        }
        // 已认证的 COMMIT 是提交点。回执丢失也保持互锁，重启后客户端重新查询。
        let _ = self.reply(Ok(offset));
        thread::sleep(Duration::from_millis(400));
        unsafe { esp_restart() }
    }
}

pub fn start(sender: mpsc::Sender<Command>) -> bool {
    let Some(key) = load_key() else { return false };
    let Ok(listener) = TcpListener::bind(("0.0.0.0", 42832)) else {
        return false;
    };
    thread::Builder::new()
        .name("water-ota".into())
        .stack_size(16384)
        .spawn(move || loop {
            if let Ok((socket, _)) = listener.accept() {
                let mut session = Session {
                    socket,
                    cipher: Aes256Gcm::new((&key).into()),
                    challenge: to_hex(&random_bytes(16)),
                    seq: 0,
                };
                BUSY.store(true, Ordering::Release);
                let _ = session.transfer(&sender);
                BUSY.store(false, Ordering::Release);
            } else {
                thread::sleep(Duration::from_secs(1));
            }
        })
        .is_ok()
}
