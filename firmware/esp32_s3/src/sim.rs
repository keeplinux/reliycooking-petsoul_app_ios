//! 传感器与饮水行为仿真。
//!
//! 这台机器还没接液位与流量传感器，App 上看到的液位、流量和饮水量都由这里生成，
//! 行为照真实猫饮水机的节奏：宠物定时喝水、净水箱下降、污水箱上升、水位低时自动补水。
//! 仿真只在打开时生效；关掉后这些字段不再上报，由真实传感器接管。

use crate::proto::random_bytes;

pub const TANK_CAPACITY_ML: i32 = 2000;
pub const DIRTY_CAPACITY_ML: i32 = 2000;
/// 水位低于该比例时自动补水。
const REFILL_BELOW_PERCENT: i32 = 30;
/// 净水箱见底、污水箱见满的判定线。
const TANK_LOW_ML: i32 = 200;
const DIRTY_FULL_ML: i32 = 1800;
/// 每小时一个趋势桶（主循环每 tick 100 毫秒）。
const TICKS_PER_HOUR: u32 = 36_000;
/// 两次饮水之间的间隔与单次时长（tick）。
const DRINK_GAP_MIN_TICKS: u32 = 150;
const DRINK_GAP_MAX_TICKS: u32 = 450;
const DRINK_MIN_TICKS: u32 = 80;
const DRINK_MAX_TICKS: u32 = 200;

pub struct Sim {
    pub tank_ml: i32,
    pub dirty_ml: i32,
    pub intake_today_ml: u32,
    pub intake_total_ml: u32,
    pub drinks: u32,
    /// 最近 24 小时每小时的饮水量，最后一格是当前小时。
    pub hourly: [u32; 24],
    /// 距离上次开始饮水过去的 tick。
    pub since_drink_ticks: u32,
    drinking_ticks: u32,
    drink_rate_ml_min: u32,
    pending_ul: u32,
    dirty_carry: u32,
    next_drink_tick: u32,
    elapsed_ticks: u32,
    hour_ticks: u32,
    seed: u32,
}

impl Sim {
    pub fn new() -> Self {
        // 开机先给一段可信的历史：猫在清晨、午后和傍晚喝得最多。
        let hourly = [0, 0, 0, 0, 0, 0, 18, 42, 26, 8, 0, 12, 38, 22, 0, 0, 9, 34, 58, 19, 0, 0, 0, 0];
        let today: u32 = hourly.iter().sum();
        let bytes = random_bytes(4);
        let seed = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) | 1;
        Self {
            tank_ml: 1420,
            dirty_ml: 380,
            intake_today_ml: today,
            intake_total_ml: 18_450 + today,
            drinks: 9,
            hourly,
            since_drink_ticks: 600,
            drinking_ticks: 0,
            drink_rate_ml_min: 0,
            pending_ul: 0,
            dirty_carry: 0,
            next_drink_tick: 120,
            elapsed_ticks: 0,
            hour_ticks: 0,
            seed,
        }
    }

    fn random(&mut self, modulo: u32) -> u32 {
        // xorshift32：只需要一个不重复的节奏，不需要密码学强度。
        let mut x = self.seed;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.seed = x;
        if modulo == 0 { 0 } else { x % modulo }
    }

    fn record_intake(&mut self, ml: u32) {
        self.intake_today_ml += ml;
        self.intake_total_ml += ml;
        self.hourly[23] += ml;
        self.tank_ml = (self.tank_ml - ml as i32).max(0);
        // 喝掉的水大约一半回到污水箱，其余留在水碗里蒸发。
        self.dirty_carry += ml;
        let to_dirty = self.dirty_carry / 2;
        self.dirty_carry -= to_dirty * 2;
        self.dirty_ml = (self.dirty_ml + to_dirty as i32).min(DIRTY_CAPACITY_ML);
    }

    /// 主循环每个 tick 调用一次。
    pub fn tick(&mut self) {
        self.elapsed_ticks += 1;
        self.since_drink_ticks = self.since_drink_ticks.saturating_add(1);
        self.hour_ticks += 1;
        if self.hour_ticks >= TICKS_PER_HOUR {
            self.hour_ticks = 0;
            self.hourly.rotate_left(1);
            self.hourly[23] = 0;
            self.intake_today_ml = self.hourly.iter().sum();
        }

        if self.drinking_ticks > 0 {
            self.drinking_ticks -= 1;
            // 每 tick 100 毫秒：rate 毫升/分钟 = rate * 1000 / 600 微升。
            self.pending_ul += self.drink_rate_ml_min * 5 / 3;
            while self.pending_ul >= 1000 {
                self.pending_ul -= 1000;
                self.record_intake(1);
            }
        } else if self.elapsed_ticks >= self.next_drink_tick {
            let duration = DRINK_MIN_TICKS + self.random(DRINK_MAX_TICKS - DRINK_MIN_TICKS);
            self.drinking_ticks = duration;
            self.drink_rate_ml_min = 30 + self.random(31);
            self.drinks += 1;
            self.since_drink_ticks = 0;
            self.next_drink_tick = self.elapsed_ticks
                + duration
                + DRINK_GAP_MIN_TICKS
                + self.random(DRINK_GAP_MAX_TICKS - DRINK_GAP_MIN_TICKS);
        }
    }

    pub fn is_drinking(&self) -> bool {
        self.drinking_ticks > 0
    }

    /// 当前流量（毫升/分钟）；没有在喝水时为 0。
    pub fn flow_rate(&self) -> u32 {
        if self.drinking_ticks > 0 { self.drink_rate_ml_min } else { 0 }
    }

    pub fn tank_percent(&self) -> u32 {
        (self.tank_ml * 100 / TANK_CAPACITY_ML).clamp(0, 100) as u32
    }

    pub fn dirty_percent(&self) -> u32 {
        (self.dirty_ml * 100 / DIRTY_CAPACITY_ML).clamp(0, 100) as u32
    }

    pub fn tank_low(&self) -> bool {
        self.tank_ml <= TANK_LOW_ML
    }

    pub fn dirty_full(&self) -> bool {
        self.dirty_ml >= DIRTY_FULL_ML
    }

    pub fn needs_refill(&self) -> bool {
        self.tank_ml * 100 < TANK_CAPACITY_ML * REFILL_BELOW_PERCENT
    }

    /// 清水泵运行期间每个 tick 往净水箱加水。
    pub fn pump_ml(&mut self, ml: i32) {
        self.tank_ml = (self.tank_ml + ml).min(TANK_CAPACITY_ML);
    }

    /// 排水阀打开期间每个 tick 从污水箱放水。
    pub fn drain_ml(&mut self, ml: i32) {
        self.dirty_ml = (self.dirty_ml - ml).max(0);
    }
}
