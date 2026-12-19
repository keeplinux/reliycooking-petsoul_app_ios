//! 独立高速实时视频流服务（TCP 42833）：
//! 单次挑战认证后在长连接上持续推送 200W (1920x1080 / 1600x1200) JPEG 帧，
//! 逐帧走 ESP32-S3 硬件 AES-256-CTR + 硬件 HMAC-SHA256（Encrypt-then-MAC），
//! 客户端断开或 OTA 启动时立即释放摄像头。
use crate::ble::load_key;
use crate::device_config::sn;
use crate::proto::{from_hex, open, random_bytes, seal, to_hex, MAX_MESSAGE};
use serde_json::json;
use std::ffi::c_void;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

const PORT: u16 = 42833;
const IO_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_JPEG: usize = 360 * 1024;

extern "C" {
    fn atk_stream_open(mode: u32, quality: u32, out_w: *mut u16, out_h: *mut u16) -> bool;
    fn atk_stream_grab(out: *mut u8, capacity: usize, out_w: *mut u16, out_h: *mut u16) -> usize;
    fn atk_stream_close();
    fn atk_stream_set_quality(quality: u32);
    fn atk_sha256(input: *const u8, len: usize, out32: *mut u8);
    fn atk_crypto_new(enc_key32: *const u8, mac_key32: *const u8) -> *mut c_void;
    fn atk_crypto_seal(
        handle: *mut c_void,
        iv16: *const u8,
        aad: *const u8,
        aad_len: usize,
        plain: *const u8,
        len: usize,
        out: *mut u8,
        tag16: *mut u8,
    ) -> bool;
    fn atk_crypto_free(handle: *mut c_void);
    fn atk_radio_boost(enable: bool);
}

struct RadioBoostGuard;
impl RadioBoostGuard {
    fn enter() -> Self {
        crate::ble::pause_advertising();
        unsafe { atk_radio_boost(true) };
        Self
    }
}
impl Drop for RadioBoostGuard {
    fn drop(&mut self) {
        unsafe { atk_radio_boost(false) };
        crate::ble::resume_advertising();
    }
}

struct ReadyFrame {
    buf: Vec<u8>,
    total_len: usize,
    jpeg_len: usize,
    fw: u16,
    fh: u16,
    grab_ms: u64,
    enc_ms: u64,
}

struct StreamGuard;
impl Drop for StreamGuard {
    fn drop(&mut self) {
        unsafe { atk_stream_close() };
    }
}

struct CryptoGuard(*mut c_void);
impl Drop for CryptoGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { atk_crypto_free(self.0) };
        }
    }
}

fn derive_session_key(key: &[u8; 32], challenge: &str, purpose: &[u8]) -> [u8; 32] {
    let mut input = Vec::with_capacity(32 + challenge.len() + purpose.len());
    input.extend_from_slice(key);
    input.extend_from_slice(challenge.as_bytes());
    input.extend_from_slice(purpose);
    let mut out = [0u8; 32];
    unsafe { atk_sha256(input.as_ptr(), input.len(), out.as_mut_ptr()) };
    out
}

fn ota_busy() -> bool {
    #[cfg(feature = "ota")]
    {
        crate::ota::is_busy()
    }
    #[cfg(not(feature = "ota"))]
    {
        false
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
        let end = chunk[..size].iter().position(|b| *b == b'\n');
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

fn send_reply(
    socket: &mut TcpStream,
    key: &[u8; 32],
    challenge: &str,
    payload: &serde_json::Value,
) -> Option<()> {
    let aad = format!("{}:{challenge}:stream-out", sn());
    let mut raw = seal(key, &aad, payload).ok()?;
    raw.push('\n');
    socket.write_all(raw.as_bytes()).ok()
}

fn handle(mut socket: TcpStream, key: &[u8; 32]) -> Option<()> {
    socket.set_nodelay(true).ok()?;
    socket.set_write_timeout(Some(IO_TIMEOUT)).ok()?;
    let challenge_bytes = random_bytes(16);
    let challenge = to_hex(&challenge_bytes);
    if socket.write_all(format!("{challenge}\n").as_bytes()).is_err() {
        println!("[STREAM] err: write challenge");
        return None;
    }

    let Some(raw) = read_line(&mut socket) else {
        println!("[STREAM] err: read_line stream-in");
        return None;
    };
    let aad_in = format!("{}:{challenge}:stream-in", sn());
    let Ok(req) = open(key, &aad_in, &raw) else {
        println!("[STREAM] err: open stream-in");
        return None;
    };
    if req.get("v").and_then(|v| v.as_u64()) != Some(1) {
        return None;
    }

    if ota_busy() {
        send_reply(&mut socket, key, &challenge, &json!({"ok":false,"error":"设备正在固件升级"}));
        return None;
    }

    let size_name = req.get("size").and_then(|v| v.as_str()).unwrap_or("fhd");
    let mode: u32 = match size_name {
        "uxga" => 1,
        "hd" => 2,
        _ => 0, // 默认 fhd = 1920x1080 (207万像素)
    };
    let req_quality = req
        .get("quality")
        .and_then(|v| v.as_u64())
        .unwrap_or(22)
        .clamp(8, 36) as u32;
    // 200W 分辨率从清晰高效档（q>=28）起播，随后按实测 Wi-Fi 发送耗时闭环微调以稳住 15 FPS
    let init_quality = if mode == 2 { req_quality } else { req_quality.max(28) };
    let min_quality: u32 = if mode == 2 { 12 } else { 16 };
    let max_quality: u32 = if mode == 2 { 34 } else { 56 };

    let mut width: u16 = 0;
    let mut height: u16 = 0;
    if !unsafe { atk_stream_open(mode, init_quality, &mut width, &mut height) } {
        println!("[STREAM] err: atk_stream_open mode={mode}");
        send_reply(&mut socket, key, &challenge, &json!({"ok":false,"error":"摄像头启动失败"}));
        return None;
    }
    let _stream_guard = StreamGuard;

    let enc_key = derive_session_key(key, &challenge, b":stream-enc-v2");
    let mac_key = derive_session_key(key, &challenge, b":stream-mac-v2");
    let crypto = CryptoGuard(unsafe { atk_crypto_new(enc_key.as_ptr(), mac_key.as_ptr()) });
    if crypto.0.is_null() {
        send_reply(&mut socket, key, &challenge, &json!({"ok":false,"error":"加密初始化失败"}));
        return None;
    }

    let mut plain_buf = Vec::new();
    let mut frame_buf_a = Vec::new();
    let mut frame_buf_b = Vec::new();
    let frame_cap = 4 + 16 + 4 + MAX_JPEG + 16;
    if plain_buf.try_reserve_exact(4 + MAX_JPEG).is_err()
        || frame_buf_a.try_reserve_exact(frame_cap).is_err()
        || frame_buf_b.try_reserve_exact(frame_cap).is_err()
    {
        send_reply(&mut socket, key, &challenge, &json!({"ok":false,"error":"可用内存不足"}));
        return None;
    }
    plain_buf.resize(4 + MAX_JPEG, 0);
    frame_buf_a.resize(frame_cap, 0);
    frame_buf_b.resize(frame_cap, 0);

    if send_reply(
        &mut socket,
        key,
        &challenge,
        &json!({"ok":true,"proto":2,"width":width,"height":height,"fps":15}),
    )
    .is_none()
    {
        return None;
    }

    // 切入高速 Wi-Fi 优先模式：暂停 BLE 广播 + 禁用 Wi-Fi Modem Sleep，退出时自动恢复
    let _radio_guard = RadioBoostGuard::enter();

    let challenge_prefix = from_hex(&challenge)?;
    let device_sn = sn();

    println!(
        "[STREAM] started {}x{} q={} (2-thread pipeline, auto-q {}..{})",
        width, height, init_quality, min_quality, max_quality
    );

    let (ready_tx, ready_rx) = mpsc::sync_channel::<ReadyFrame>(1);
    let (free_tx, free_rx) = mpsc::sync_channel::<Vec<u8>>(2);
    let _ = free_tx.send(frame_buf_a);
    let _ = free_tx.send(frame_buf_b);

    let tx_failed = Arc::new(AtomicBool::new(false));
    let tx_failed_flag = Arc::clone(&tx_failed);
    let target_q = Arc::new(AtomicU32::new(init_quality));
    let target_q_tx = Arc::clone(&target_q);

    let tx_handle = thread::Builder::new()
        .name("stream-tx".into())
        .stack_size(4096)
        .spawn(move || {
            let mut sent: u32 = 0;
            let mut stat_frames: u32 = 0;
            let mut stat_bytes: usize = 0;
            let mut stat_grab_ms: u64 = 0;
            let mut stat_enc_ms: u64 = 0;
            let mut stat_tx_ms: u64 = 0;
            let mut stat_start = Instant::now();

            while let Ok(frame) = ready_rx.recv() {
                let tx_t0 = Instant::now();
                if let Err(e) = socket.write_all(&frame.buf[..frame.total_len]) {
                    println!("[STREAM] stop: write_all err={:?} seq={}", e.kind(), sent);
                    tx_failed_flag.store(true, Ordering::Relaxed);
                    break;
                }
                let tx_ms = tx_t0.elapsed().as_millis() as u64;
                let _ = free_tx.send(frame.buf);

                sent = sent.wrapping_add(1);
                stat_frames += 1;
                stat_bytes += frame.jpeg_len;
                stat_grab_ms += frame.grab_ms;
                stat_enc_ms += frame.enc_ms;
                stat_tx_ms += tx_ms;

                if stat_frames >= 10 {
                    let ms = stat_start.elapsed().as_millis().max(1) as u32;
                    let fps_x10 = (stat_frames * 10_000) / ms;
                    let avg_kb = (stat_bytes / stat_frames as usize) / 1024;
                    let avg_tx = stat_tx_ms / stat_frames as u64;
                    let cur_q = target_q_tx.load(Ordering::Relaxed);
                    // 闭环码率控制：目标 15 FPS（单帧发送 < 68ms）
                    let next_q = if avg_tx > 95 && cur_q < max_quality {
                        (cur_q + 6).min(max_quality)
                    } else if avg_tx > 72 && cur_q < max_quality {
                        (cur_q + 3).min(max_quality)
                    } else if avg_tx < 48 && cur_q > min_quality {
                        cur_q.saturating_sub(2).max(min_quality)
                    } else {
                        cur_q
                    };
                    if next_q != cur_q {
                        target_q_tx.store(next_q, Ordering::Relaxed);
                    }
                    println!(
                        "[STREAM] {}x{} {}.{} fps avg={}KB q={}->{} grab={}ms enc={}ms tx={}ms",
                        frame.fw,
                        frame.fh,
                        fps_x10 / 10,
                        fps_x10 % 10,
                        avg_kb,
                        cur_q,
                        next_q,
                        stat_grab_ms / stat_frames as u64,
                        stat_enc_ms / stat_frames as u64,
                        avg_tx
                    );
                    stat_frames = 0;
                    stat_bytes = 0;
                    stat_grab_ms = 0;
                    stat_enc_ms = 0;
                    stat_tx_ms = 0;
                    stat_start = Instant::now();
                }
            }
            sent
        });

    let Ok(tx_handle) = tx_handle else {
        println!("[STREAM] err: spawn stream-tx failed");
        return None;
    };

    let mut seq: u32 = 0;
    let mut misses: u32 = 0;
    let mut applied_q = init_quality;

    loop {
        if ota_busy() || tx_failed.load(Ordering::Relaxed) {
            break;
        }
        let want_q = target_q.load(Ordering::Relaxed);
        if want_q != applied_q {
            unsafe { atk_stream_set_quality(want_q) };
            applied_q = want_q;
        }
        let Ok(mut frame_buf) = free_rx.recv() else {
            break;
        };
        if ota_busy() || tx_failed.load(Ordering::Relaxed) {
            break;
        }

        let mut fw: u16 = width;
        let mut fh: u16 = height;
        let mut jpeg_len: usize = 0;
        let mut grab_ms: u64 = 0;
        while jpeg_len == 0 {
            if ota_busy() || tx_failed.load(Ordering::Relaxed) {
                break;
            }
            let tg = Instant::now();
            jpeg_len = unsafe {
                atk_stream_grab(
                    plain_buf[4..].as_mut_ptr(),
                    MAX_JPEG,
                    &mut fw,
                    &mut fh,
                )
            };
            grab_ms = tg.elapsed().as_millis() as u64;
            if jpeg_len == 0 {
                misses += 1;
                if misses >= 15 {
                    println!("[STREAM] stop: 15 grab misses");
                    break;
                }
                thread::sleep(Duration::from_millis(10));
            }
        }
        if jpeg_len == 0 {
            break;
        }
        misses = 0;

        plain_buf[0..2].copy_from_slice(&fw.to_be_bytes());
        plain_buf[2..4].copy_from_slice(&fh.to_be_bytes());
        let plain_len = 4 + jpeg_len;
        let body_len = 16 + plain_len + 16;

        let mut iv = [0u8; 16];
        iv[..8].copy_from_slice(&challenge_prefix[..8]);
        iv[8..12].copy_from_slice(&seq.to_be_bytes());
        let aad = format!("{device_sn}:{challenge}:frame:{seq}");

        frame_buf[0..4].copy_from_slice(&(body_len as u32).to_be_bytes());
        frame_buf[4..20].copy_from_slice(&iv);

        let te = Instant::now();
        let sealed = unsafe {
            atk_crypto_seal(
                crypto.0,
                iv.as_ptr(),
                aad.as_ptr(),
                aad.len(),
                plain_buf.as_ptr(),
                plain_len,
                frame_buf[20..].as_mut_ptr(),
                frame_buf[20 + plain_len..].as_mut_ptr(),
            )
        };
        let enc_ms = te.elapsed().as_millis() as u64;
        if !sealed {
            println!("[STREAM] err: atk_crypto_seal failed");
            break;
        }

        if ready_tx
            .send(ReadyFrame {
                buf: frame_buf,
                total_len: 4 + body_len,
                jpeg_len,
                fw,
                fh,
                grab_ms,
                enc_ms,
            })
            .is_err()
        {
            break;
        }
        seq = seq.wrapping_add(1);
    }

    drop(ready_tx);
    let sent = tx_handle.join().unwrap_or(seq);
    println!("[STREAM] closed after {} frames", sent);
    Some(())
}

pub fn start() -> bool {
    let Some(key) = load_key() else {
        return false;
    };
    let worker = thread::Builder::new()
        .name("water-stream".into())
        .stack_size(16384);
    if worker
        .spawn(move || loop {
            if let Ok(listener) = TcpListener::bind(("0.0.0.0", PORT)) {
                println!("[STREAM] listening on port {}", PORT);
                while let Ok((socket, _)) = listener.accept() {
                    println!("[STREAM] client connected");
                    let _ = handle(socket, &key);
                }
            }
            thread::sleep(Duration::from_secs(2));
        })
        .is_err()
    {
        println!("[WARN] 视频流服务线程启动失败");
        return false;
    }
    true
}
