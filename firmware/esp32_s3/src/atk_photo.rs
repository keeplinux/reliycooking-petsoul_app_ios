//! 仅主循环可调用。相册是本次启动的内存快照，卡上原件不参与网络枚举。
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::time::{Duration, Instant};

pub const PHOTO_WIDTH: usize = 640;
pub const PHOTO_HEIGHT: usize = 480;
pub const FORMAT: &str = "jpeg";
const CAP: usize = 128 * 1024;

extern "C" {
    fn atk_init() -> u32;
    fn atk_capture(out: *mut u8, capacity: usize) -> usize;
    fn atk_save(data: *const u8, len: usize) -> bool;
}

struct Photo {
    id: u32,
    uptime: u32,
    data: Vec<u8>,
}

pub struct PhotoStore {
    camera: bool,
    sd: bool,
    saved: Option<bool>,
    last: Option<Instant>,
    photos: VecDeque<Photo>,
    next_id: u32,
}

impl PhotoStore {
    pub fn new() -> Self {
        let flags = unsafe { atk_init() };
        let camera = flags & 1 != 0;
        let sd = flags & 2 != 0;
        println!("[ATK] camera={camera} sd={sd}");
        Self {
            camera, sd, saved: None, last: None,
            photos: VecDeque::new(),
            next_id: unsafe { esp_idf_sys::esp_random() } & 0x7fffffff | 1,
        }
    }

    pub fn status(&self, mut state: Value) -> Value {
        state["board"] = json!("DNESP32S3");
        state["camera"] = json!(self.camera);
        state["photos"] = json!(self.camera);
        state["sd"] = json!(self.sd);
        if let Some(ok) = self.saved {
            state["saved"] = json!(ok);
        }
        state
    }

    pub fn capture(&mut self, uptime: u32) -> Result<u32, &'static str> {
        if !self.camera { return Err("摄像头未就绪"); }
        if self.last.is_some_and(|at| at.elapsed() < Duration::from_millis(1200)) {
            return Err("请稍后再拍");
        }
        self.last = Some(Instant::now());
        let mut data = Vec::new();
        data.try_reserve_exact(CAP).map_err(|_| "可用内存不足")?;
        data.resize(CAP, 0);
        let len = unsafe { atk_capture(data.as_mut_ptr(), CAP) };
        data.truncate(len);
        if len > CAP || !data.starts_with(&[255, 216]) || !data.ends_with(&[255, 217]) {
            return Err("摄像头抓拍失败");
        }
        let saved = self.sd && unsafe { atk_save(data.as_ptr(), len) };
        self.saved = Some(saved);
        let id = self.next_id;
        self.next_id = self.next_id.wrapping_add(1).max(1);
        if self.photos.len() == 6 { self.photos.pop_front(); }
        self.photos.push_back(Photo { id, uptime, data });
        println!("[ATK] JPEG bytes={len} saved={saved}");
        Ok(id)
    }

    pub fn list(&self) -> Vec<(u32, u32, usize)> {
        self.photos.iter().map(|p| (p.id, p.uptime, p.data.len())).collect()
    }

    pub fn chunk(&self, id: u32, index: u32, lan: bool) -> Option<(usize, u32, Vec<u8>)> {
        let p = self.photos.iter().find(|p| p.id == id)?;
        let size = if lan { 1200 } else { 400 };
        let segments = p.data.chunks(size);
        let total = segments.len();
        let bytes = segments.into_iter().nth(index as usize)?;
        Some((total, p.uptime, bytes.to_vec()))
    }
}
