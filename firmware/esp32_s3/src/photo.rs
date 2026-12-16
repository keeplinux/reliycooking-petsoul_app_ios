//! 合成监控照片。
//!
//! 摄像头还没接好，这里生成一张带时间戳的占位图，经蓝牙分片回传给 App。
//! 画面内容与设备状态一致：净水箱液位决定水碗的水位，喝水时会多一只"猫"。
//! 像素为 RGB565，按行程编码（RLE）压缩：每个行程是 [长度, 高字节, 低字节]。

pub const FORMAT: &str = "rgb565-rle";
pub const PHOTO_WIDTH: usize = 80;
pub const PHOTO_HEIGHT: usize = 60;
/// 每条通知携带的 RLE 字节数：十六进制后仍能装进 2048 字节的报文上限。
pub const PHOTO_CHUNK: usize = 400;
/// 设备内存里保留的最近几张照片。
const MAX_PHOTOS: usize = 8;

/// 5x7 点阵字模：每列一个字节，最低位是顶行。
fn glyph(ch: char) -> [u8; 5] {
    match ch {
        '0' => [0x3E, 0x51, 0x49, 0x45, 0x3E],
        '1' => [0x00, 0x42, 0x7F, 0x40, 0x00],
        '2' => [0x42, 0x61, 0x51, 0x49, 0x46],
        '3' => [0x21, 0x41, 0x45, 0x4B, 0x31],
        '4' => [0x18, 0x14, 0x12, 0x7F, 0x10],
        '5' => [0x27, 0x45, 0x45, 0x45, 0x39],
        '6' => [0x3C, 0x4A, 0x49, 0x49, 0x30],
        '7' => [0x01, 0x71, 0x09, 0x05, 0x03],
        '8' => [0x36, 0x49, 0x49, 0x49, 0x36],
        '9' => [0x06, 0x49, 0x49, 0x29, 0x1E],
        ':' => [0x00, 0x36, 0x36, 0x00, 0x00],
        'U' => [0x3F, 0x40, 0x40, 0x40, 0x3F],
        'P' => [0x7F, 0x09, 0x09, 0x09, 0x06],
        'S' => [0x46, 0x49, 0x49, 0x49, 0x31],
        'I' => [0x00, 0x41, 0x7F, 0x41, 0x00],
        'M' => [0x7F, 0x02, 0x0C, 0x02, 0x7F],
        '-' => [0x08, 0x08, 0x08, 0x08, 0x08],
        _ => [0x00, 0x00, 0x00, 0x00, 0x00],
    }
}

fn rgb565(red: u8, green: u8, blue: u8) -> u16 {
    ((red as u16 & 0xF8) << 8) | ((green as u16 & 0xFC) << 3) | (blue as u16 >> 3)
}

struct Canvas {
    pixels: Vec<u16>,
}

impl Canvas {
    fn new() -> Self {
        Self {
            pixels: vec![0; PHOTO_WIDTH * PHOTO_HEIGHT],
        }
    }

    fn set(&mut self, x: usize, y: usize, color: u16) {
        if x < PHOTO_WIDTH && y < PHOTO_HEIGHT {
            self.pixels[y * PHOTO_WIDTH + x] = color;
        }
    }

    fn fill_rect(&mut self, x0: usize, y0: usize, x1: usize, y1: usize, color: u16) {
        for y in y0..=y1.min(PHOTO_HEIGHT - 1) {
            for x in x0..=x1.min(PHOTO_WIDTH - 1) {
                self.set(x, y, color);
            }
        }
    }

    fn fill_ellipse(&mut self, cx: i32, cy: i32, rx: i32, ry: i32, color: u16) {
        for y in (cy - ry).max(0)..=(cy + ry).min(PHOTO_HEIGHT as i32 - 1) {
            for x in (cx - rx).max(0)..=(cx + rx).min(PHOTO_WIDTH as i32 - 1) {
                let dx = (x - cx) * ry;
                let dy = (y - cy) * rx;
                if dx * dx + dy * dy <= rx * rx * ry * ry {
                    self.set(x as usize, y as usize, color);
                }
            }
        }
    }

    fn draw_text(&mut self, x0: usize, y0: usize, text: &str, color: u16) {
        let mut cursor = x0;
        for ch in text.chars() {
            let columns = glyph(ch);
            for (index, column) in columns.iter().enumerate() {
                for row in 0..7 {
                    if column >> row & 1 == 1 {
                        self.set(cursor + index, y0 + row, color);
                    }
                }
            }
            cursor += 6;
        }
    }

    fn rle(&self) -> Vec<u8> {
        let mut out = Vec::new();
        let mut index = 0;
        while index < self.pixels.len() {
            let color = self.pixels[index];
            let mut run = 1;
            while index + run < self.pixels.len() && self.pixels[index + run] == color && run < 255 {
                run += 1;
            }
            out.push(run as u8);
            out.push((color >> 8) as u8);
            out.push((color & 0xFF) as u8);
            index += run;
        }
        out
    }
}

fn two(value: u32) -> String {
    format!("{value:02}")
}

/// 画一张监控占位图：房间背景、水碗与水位、喝水时的猫、左下角时间戳。
fn render(tank_percent: u32, drinking: bool, uptime: u32, id: u32) -> Vec<u8> {
    let mut canvas = Canvas::new();
    for y in 0..PHOTO_HEIGHT {
        // 自上而下由暗到亮的墙面。
        let shade = 24 + (y as u32 * 40 / PHOTO_HEIGHT as u32) as u8;
        let color = rgb565(shade, shade + 4, shade + 12);
        for x in 0..PHOTO_WIDTH {
            canvas.set(x, y, color);
        }
    }
    // 地板
    canvas.fill_rect(0, 46, PHOTO_WIDTH - 1, PHOTO_HEIGHT - 1, rgb565(58, 46, 36));

    // 水碗：外沿 + 水面，水位跟着净水箱走。
    canvas.fill_ellipse(40, 44, 22, 8, rgb565(206, 208, 214));
    let water_top = 44 - (tank_percent as i32 * 5 / 100);
    canvas.fill_ellipse(40, water_top.max(38), 19, 5, rgb565(52, 132, 196));
    canvas.fill_rect(21, 42, 59, 46, rgb565(206, 208, 214));

    // 喝水时的猫：身体 + 头 + 耳朵。
    if drinking {
        let fur = rgb565(232, 186, 120);
        canvas.fill_ellipse(58, 34, 9, 7, fur);
        canvas.fill_ellipse(49, 36, 6, 5, fur);
        canvas.fill_rect(46, 29, 47, 31, fur);
        canvas.fill_rect(51, 29, 52, 31, fur);
        canvas.fill_rect(40, 40, 46, 43, fur);
    }

    let hours = uptime / 3600;
    let minutes = uptime % 3600 / 60;
    let seconds = uptime % 60;
    // 画布只有 80 像素宽、每个字符 6 像素，标签最多 13 个字符
    let stamp = format!(
        "S{} {}:{}:{}",
        id % 100,
        two(hours),
        two(minutes),
        two(seconds)
    );
    canvas.draw_text(2, 2, &stamp, rgb565(240, 240, 240));
    canvas.rle()
}

pub struct Photo {
    pub id: u32,
    pub uptime: u32,
    pub data: Vec<u8>,
}

pub struct PhotoStore {
    photos: Vec<Photo>,
    next_id: u32,
}

impl PhotoStore {
    pub fn new() -> Self {
        Self {
            photos: Vec::new(),
            next_id: 1,
        }
    }

    /// 抓拍一张并返回它的编号；超过上限时丢掉最旧的一张。
    pub fn capture(&mut self, uptime: u32, tank_percent: u32, drinking: bool) -> u32 {
        let id = self.next_id;
        self.next_id += 1;
        let data = render(tank_percent, drinking, uptime, id);
        self.photos.push(Photo { id, uptime, data });
        if self.photos.len() > MAX_PHOTOS {
            self.photos.remove(0);
        }
        id
    }

    /// 照片清单：(编号, 抓拍时的开机秒数, 压缩后字节数)。
    pub fn list(&self) -> Vec<(u32, u32, usize)> {
        self.photos
            .iter()
            .map(|photo| (photo.id, photo.uptime, photo.data.len()))
            .collect()
    }

    /// 取一张照片的第 index 段，返回 (总分段数, 抓拍时的开机秒数, 数据)。
    pub fn chunk(&self, id: u32, index: u32) -> Option<(usize, u32, Vec<u8>)> {
        let photo = self.photos.iter().find(|item| item.id == id)?;
        let total = photo.data.len().div_ceil(PHOTO_CHUNK).max(1);
        let start = index as usize * PHOTO_CHUNK;
        if start >= photo.data.len() {
            return None;
        }
        let end = (start + PHOTO_CHUNK).min(photo.data.len());
        Some((total, photo.uptime, photo.data[start..end].to_vec()))
    }
}
