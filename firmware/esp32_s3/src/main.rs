// DNESP32S3 通过 USB 转串口调试，原生 USB 未连接时标准输出可能报错。
// 调试信息使用 UART，任何输出错误都不应导致控制循环重启。
#[cfg(feature = "atk")]
macro_rules! println {
    ($($arg:tt)*) => {{
        if let Ok(line) = std::ffi::CString::new(format!($($arg)*)) {
            unsafe { esp_idf_sys::esp_rom_printf(c"%s\n".as_ptr(), line.as_ptr()); }
        }
    }};
}

mod ble;
mod lan;
#[cfg(not(any(feature = "ota", feature = "atk")))]
mod device_config {
    include!("device_config.rs");
    pub fn sn() -> &'static str { DEVICE_SN }
    pub fn key_hex() -> &'static str { DEVICE_KEY_HEX }
}
#[cfg(any(feature = "ota", feature = "atk"))]
#[path = "identity.rs"]
mod device_config;
#[cfg(feature = "ota")]
include!(concat!(env!("OUT_DIR"), "/ota_build.rs"));
#[cfg(feature = "ota")]
mod ota;
#[cfg(feature = "ota-lab")]
mod cloud;
mod led;
#[cfg(feature = "atk")]
mod atk;
#[cfg(feature = "atk")]
mod stream;
#[cfg_attr(feature = "atk", path = "atk_photo.rs")]
mod photo;
mod proto;
#[cfg(not(feature = "atk"))]
mod pump;
#[cfg(not(feature = "atk"))]
mod servo;
mod sim;
#[cfg(not(feature = "atk"))]
mod xl8574;

use esp_idf_hal::gpio::PinDriver;
#[cfg(not(feature = "atk"))]
use esp_idf_hal::gpio::Pull;
use esp_idf_hal::peripherals::Peripherals;
use esp_idf_svc::eventloop::EspSystemEventLoop;
use esp_idf_svc::nvs::{EspDefaultNvs, EspDefaultNvsPartition, EspNvs};
use esp_idf_svc::wifi::{AuthMethod, ClientConfiguration, Configuration, EspWifi};
use serde_json::{json, Value};
use std::sync::mpsc;
use std::thread::sleep;
use std::time::{Duration, Instant};

use ble::{Action, Command};
use led::Color;
#[cfg(not(feature = "atk"))]
use led::Led;
#[cfg(feature = "atk")]
use atk::{Led, Pump, Servo};
#[cfg(not(feature = "atk"))]
use pump::Pump;
#[cfg(not(feature = "atk"))]
use servo::Servo;
#[cfg(not(feature = "atk"))]
use xl8574::Xl8574;

// ---- XL8574 pin assignments (from hardware.md) ----
const PIN_BUZZER: u8 = 0; // P0 - output, beeper
const _PIN_CAM_PWDN: u8 = 1; // P1 - output (reserved)
const _PIN_CAM_RESET: u8 = 2; // P2 - output (reserved)
const PIN_KEY_USER2: u8 = 3; // P3 - input, HIGH = 按键按下, 切换舵机
const PIN_TANK_LOW: u8 = 4; // P4 - input, HIGH = 净水箱缺水
const _PIN_TANK_HIGH: u8 = 5; // P5 - input, HIGH = 净水箱已满（仅指示）
const PIN_DIRTY_FULL: u8 = 6; // P6 - input, HIGH = 污水箱已满
const PIN_KEY_USER1: u8 = 7; // P7 - input, HIGH = 按键按下

// ---- Timing ----
const POLL_INTERVAL: Duration = Duration::from_millis(100);
const TICKS_PER_SEC: u32 = 10;
const PUMP_DEFAULT_SECONDS: u32 = 10;
const FLOW_TICKS_MAX: u32 = 18_000; // 30 min
const DRAIN_TICKS_MAX: u32 = 600; // 60 sec
const WIFI_JOIN_TIMEOUT_TICKS: u32 = 300; // 30 sec
const STATE_HEARTBEAT_TICKS: u32 = 20; // 2 sec
/// 状态变化触发的上报最小间隔：仿真数据每个 tick 都在变，不节流会把通知队列占满、拖慢照片回传。
const STATE_MIN_GAP_TICKS: u32 = 5; // 0.5 sec
/// 照片传输期间暂停常规状态上报的时长：照片分段和状态共用一条通知队列，
/// 状态每 0.5 秒占一次队列，照片就要排在后面等。指令回执不受影响。
const PHOTO_QUIET_TICKS: u32 = 40; // 4 sec
const BEEP_ON_MS: u64 = 100;
const BEEP_OFF_MS: u64 = 100;
const BEEP_COUNT: u32 = 3;
const SERVO_ROTATE_DURATION: Duration = Duration::from_millis(600); // 90° timing, calibrate on HW
/// 一次扫描最多回传的网络数（按信号强度排序去重），保证报文不超过 2048 字节。
const MAX_NETWORKS: usize = 10;
/// 两次 WiFi 扫描的最小间隔，防止反复扫描。
const SCAN_MIN_GAP_TICKS: u32 = 50; // 5 sec
/// 累计计数写入 NVS 的间隔。
const COUNTER_SAVE_TICKS: u32 = 3000; // 5 min
/// 状态报文附带累计计数的间隔。计数每秒都在变，若每条都带会让通知排队、界面状态滞后。
const COUNTER_REPORT_TICKS: u32 = 50; // 5 sec

/// 设备运行状态，由主循环独占。
#[derive(Default)]
struct DeviceState {
    pump_ticks: u32,
    flow_ticks: u32,
    drain_ticks: u32,
    drain_open: bool,
    light_override: Option<String>,
    wifi_ip: Option<String>,
    /// 一键换水的进行阶段；None 表示没有换水在途。
    exchange: Option<Exchange>,
}

/// 一键换水的阶段：排水中 → 加水中。
#[derive(Clone, Copy)]
enum Exchange {
    Draining { fill_seconds: u32 },
    Filling,
}

/// 设备累计计数：按间隔写入 NVS，重启后继续累加。
#[derive(Default)]
struct Counters {
    pump_runs: u32,
    pump_ticks: u32,
    drain_runs: u32,
    drain_ticks: u32,
    flow_ticks: u32,
    exchanges: u32,
    dirty: bool,
}

fn load_counters(store: Option<&EspDefaultNvs>) -> Counters {
    let mut counters = Counters::default();
    let Some(store) = store else {
        println!("[WARN] 计数存储不可用，累计数据仅本次开机有效");
        return counters;
    };
    let read = |key: &str| store.get_u32(key).ok().flatten().unwrap_or(0);
    counters.pump_runs = read("pumpRuns");
    counters.pump_ticks = read("pumpTicks");
    counters.drain_runs = read("drainRuns");
    counters.drain_ticks = read("drainTicks");
    counters.flow_ticks = read("flowTicks");
    counters.exchanges = read("exchanges");
    counters
}

/// 传感器与饮水量仿真开关：没写过就默认开启，这台机器的液位与流量传感器还没接。
fn load_simulated(store: Option<&EspDefaultNvs>) -> bool {
    let Some(store) = store else {
        return true;
    };
    store
        .get_u32("simulated")
        .ok()
        .flatten()
        .map(|value| value != 0)
        .unwrap_or(true)
}

fn save_simulated(store: Option<&EspDefaultNvs>, on: bool) {
    if let Some(store) = store {
        if store.set_u32("simulated", on as u32).is_err() {
            println!("[WARN] 仿真开关写入失败");
        }
    }
}

fn save_counters(store: Option<&EspDefaultNvs>, counters: &mut Counters) {
    if !counters.dirty {
        return;
    }
    let Some(store) = store else {
        counters.dirty = false;
        return;
    };
    let saved = store.set_u32("pumpRuns", counters.pump_runs).is_ok()
        && store.set_u32("pumpTicks", counters.pump_ticks).is_ok()
        && store.set_u32("drainRuns", counters.drain_runs).is_ok()
        && store.set_u32("drainTicks", counters.drain_ticks).is_ok()
        && store.set_u32("flowTicks", counters.flow_ticks).is_ok()
        && store.set_u32("exchanges", counters.exchanges).is_ok();
    if saved {
        counters.dirty = false;
    } else {
        println!("[WARN] 累计计数写入失败");
    }
}

/// 正在进行的配网请求。
struct Joining {
    request_id: String,
    ssid: String,
    started: u32,
    profile: String,
}

fn color_for(mode: &str) -> Color {
    match mode {
        "red" => Color::RED,
        "green" => Color::GREEN,
        "blue" => Color::BLUE,
        "amber" => Color { red: 255, green: 128, blue: 0 },
        "white" => Color { red: 255, green: 255, blue: 255 },
        _ => Color::OFF,
    }
}

fn state_json(
    state: &DeviceState,
    counters: &Counters,
    sim: Option<&sim::Sim>,
    include_counters: bool,
    tank_low: bool,
    dirty_full: bool,
    alarm: bool,
    light: &str,
    uptime_ticks: u32,
) -> Value {
    let mut value = json!({
        "tankLow": tank_low,
        "dirtyFull": dirty_full,
        "alarm": alarm,
        "pump": state.pump_ticks > 0,
        "flow": state.flow_ticks > 0,
        "draining": state.drain_ticks > 0,
        "drainOpen": state.drain_open,
        "light": light,
        "lightOverride": state.light_override,
        "wifi": state.wifi_ip,
        "uptime": uptime_ticks / TICKS_PER_SEC,
        // 仿真开关始终上报：关闭时不再带 sensors/intake，App 靠这个字段判断固件支持开关
        "simulated": sim.is_some(),
        // 监控照片能力位：App 据此决定是否提供抓拍，不再靠超时猜固件支不支持
        "photos": true,
        "exchange": state.exchange.map(|phase| match phase {
            Exchange::Draining { .. } => "draining",
            Exchange::Filling => "filling",
        }),
    });
    if let Some(sim) = sim {
        value["sensors"] = json!({
            "tankLevel": sim.tank_percent(),
            "dirtyLevel": sim.dirty_percent(),
            "flowRate": sim.flow_rate(),
            "simulated": true,
        });
        value["intake"] = json!({
            "todayMl": sim.intake_today_ml,
            "totalMl": sim.intake_total_ml,
            "drinks": sim.drinks,
            "sinceDrinkSec": sim.since_drink_ticks / TICKS_PER_SEC,
        });
    }
    // 累计计数与趋势数组只在需要时附带，避免每条状态都变大
    if include_counters {
        value["counters"] = json!({
            "pumpRuns": counters.pump_runs,
            "pumpSeconds": counters.pump_ticks / TICKS_PER_SEC,
            "drainRuns": counters.drain_runs,
            "drainSeconds": counters.drain_ticks / TICKS_PER_SEC,
            "flowSeconds": counters.flow_ticks / TICKS_PER_SEC,
            "exchanges": counters.exchanges,
        });
        if let Some(sim) = sim {
            value["intake"]["hourly"] = json!(sim.hourly.to_vec());
        }
    }
    value
}

/// 执行远程指令，返回被拒绝的原因。
fn apply_action(
    action: Action,
    state: &mut DeviceState,
    counters: &mut Counters,
    alarm: bool,
    pump: &mut Pump,
    bowl_pump: &mut Pump,
    servo: &mut Servo,
) -> Option<String> {
    match action {
        Action::Pump { seconds } => {
            if alarm {
                return Some("水位告警，禁止供水".to_string());
            }
            if state.exchange.is_some() {
                return Some("换水正在进行".to_string());
            }
            if state.pump_ticks > 0 {
                return Some("清水泵正在运行".to_string());
            }
            state.pump_ticks = seconds * TICKS_PER_SEC;
            pump.start().ok();
            counters.pump_runs += 1;
            counters.dirty = true;
            println!("[INFO] 远程供水 {seconds} 秒");
            None
        }
        Action::Flow { on } => {
            if on {
                if state.exchange.is_some() {
                    return Some("换水正在进行".to_string());
                }
                state.flow_ticks = FLOW_TICKS_MAX;
                if state.drain_ticks == 0 {
                    bowl_pump.start().ok();
                }
                println!("[INFO] 远程开启流动水");
            } else {
                state.flow_ticks = 0;
                if state.drain_ticks == 0 {
                    bowl_pump.stop().ok();
                }
                println!("[INFO] 远程关闭流动水");
            }
            None
        }
        Action::Drain { open } => {
            if open == state.drain_open {
                return None;
            }
            if open {
                if state.exchange.is_some() {
                    return Some("换水正在进行".to_string());
                }
                servo.rotate_cw().ok();
                sleep(SERVO_ROTATE_DURATION);
                servo.stop().ok();
                state.drain_open = true;
                state.flow_ticks = 0;
                state.drain_ticks = DRAIN_TICKS_MAX;
                bowl_pump.start().ok();
                counters.drain_runs += 1;
                counters.dirty = true;
                println!("[INFO] 远程排水启动");
            } else {
                servo.rotate_ccw().ok();
                sleep(SERVO_ROTATE_DURATION);
                servo.stop().ok();
                state.drain_open = false;
                state.drain_ticks = 0;
                // 手动关阀即取消换水，不再自动补水
                state.exchange = None;
                if state.flow_ticks == 0 {
                    bowl_pump.stop().ok();
                }
                println!("[INFO] 远程排水关闭");
            }
            None
        }
        Action::Light { mode } => {
            if cfg!(feature = "atk") && !matches!(mode.as_str(), "auto" | "white" | "off") {
                return Some("开发板指示灯只支持开关".into());
            }
            if mode == "auto" {
                state.light_override = None;
                None
            } else if matches!(mode.as_str(), "off" | "red" | "green" | "blue" | "amber" | "white") {
                state.light_override = Some(mode);
                None
            } else {
                Some("未知灯光模式".to_string())
            }
        }
        Action::Exchange {
            drain_seconds,
            fill_seconds,
        } => {
            if alarm {
                return Some("水位告警，禁止换水".to_string());
            }
            if state.exchange.is_some() {
                return Some("换水正在进行".to_string());
            }
            if state.pump_ticks > 0 {
                return Some("清水泵正在运行".to_string());
            }
            if state.drain_open {
                return Some("排水阀已打开，请先关闭".to_string());
            }
            servo.rotate_cw().ok();
            sleep(SERVO_ROTATE_DURATION);
            servo.stop().ok();
            state.drain_open = true;
            state.flow_ticks = 0;
            state.drain_ticks = drain_seconds * TICKS_PER_SEC;
            state.exchange = Some(Exchange::Draining { fill_seconds });
            bowl_pump.start().ok();
            counters.drain_runs += 1;
            counters.exchanges += 1;
            counters.dirty = true;
            println!("[INFO] 换水启动：排水 {drain_seconds} 秒后补水 {fill_seconds} 秒");
            None
        }
        // 扫描、仿真开关与照片由主循环单独处理，不会走到这里。
        Action::WifiScan | Action::Sim { .. } | Action::PhotoList | Action::Photo { .. } => None,
        Action::Status => None,
    }
}

/// 扫描附近 2.4GHz WiFi：同名网络只保留信号最强的一个，按强度降序返回。
fn scan_networks(wifi: &mut EspWifi, started: &mut bool) -> Result<Vec<Value>, String> {
    if !*started {
        let configuration = Configuration::Client(ClientConfiguration::default());
        wifi.set_configuration(&configuration)
            .map_err(|error| format!("WiFi 启动失败：{error}"))?;
        wifi.start()
            .map_err(|error| format!("WiFi 启动失败：{error}"))?;
        *started = true;
    }
    // 实测蓝牙连接期间整轮扫描固定约 10 秒，缩短信道停留时间无效（射频与蓝牙共用），因此沿用默认参数
    let scan_started = Instant::now();
    let records = wifi
        .scan()
        .map_err(|error| format!("扫描失败：{error}"))?;
    // 只打印数量与耗时，不打印网络名
    println!(
        "[INFO] WiFi 扫描完成：{} 个网络，耗时 {} 毫秒",
        records.len(),
        scan_started.elapsed().as_millis()
    );
    let mut best: Vec<(String, i8, bool)> = Vec::new();
    for ap in records {
        let ssid = ap.ssid.to_string();
        if ssid.is_empty() || ssid.contains('\0') {
            continue;
        }
        let secure = !matches!(ap.auth_method, None | Some(AuthMethod::None));
        match best.iter_mut().find(|item| item.0 == ssid) {
            Some(item) => {
                if ap.signal_strength > item.1 {
                    item.1 = ap.signal_strength;
                    item.2 = secure;
                }
            }
            None => best.push((ssid, ap.signal_strength, secure)),
        }
    }
    best.sort_by(|a, b| b.1.cmp(&a.1));
    best.truncate(MAX_NETWORKS);
    Ok(best
        .into_iter()
        .map(|(ssid, rssi, secure)| json!({ "ssid": ssid, "rssi": rssi, "secure": secure }))
        .collect())
}

const WIFI_PROFILE: &str = "wifiProfile";
const RETRY_INTERVAL: Duration = Duration::from_secs(35);

fn profile_aad() -> String {
    format!("{}:wifi-profile", device_config::sn())
}

#[inline(never)]
fn seal_profile(ssid: &str, password: &str) -> Option<String> {
    let value = json!({"ssid":ssid,"password":password});
    proto::seal(&ble::load_key()?, &profile_aad(), &value).ok()
}

#[inline(never)]
fn load_profile(store: Option<&EspDefaultNvs>) -> Option<String> {
    let mut buf = vec![0; proto::MAX_MESSAGE];
    let bytes = store?.get_blob(WIFI_PROFILE, &mut buf).ok()??;
    Some(std::str::from_utf8(bytes).ok()?.to_owned())
}

// EspNvs::set_blob 会先擦除旧值。用 IDF 原生覆盖写保留上一次成功的配置。
fn save_profile(profile: &str) -> bool {
    use esp_idf_svc::sys::*;
    let mut handle = 0;
    // 仅在主循环配网成功时打开一次句柄，字符串和密文在整个调用期间有效。
    unsafe {
        if nvs_open(c"petsoul".as_ptr(), nvs_open_mode_t_NVS_READWRITE, &mut handle) != 0 {
            return false;
        }
        let saved = nvs_set_blob(
            handle,
            c"wifiProfile".as_ptr(),
            profile.as_ptr().cast(),
            profile.len(),
        ) == 0 && nvs_commit(handle) == 0;
        nvs_close(handle);
        saved
    }
}

#[inline(never)]
fn open_profile(profile: &str) -> Option<Value> {
    let value = proto::open(&ble::load_key()?, &profile_aad(), profile).ok()?;
    value.get("ssid")?.as_str()?;
    value.get("password")?.as_str()?;
    Some(value)
}

#[inline(never)]
fn reconnect(wifi: &mut EspWifi, started: &mut bool, profile: &str) -> Option<()> {
    let value = open_profile(profile)?;
    let ssid = value.get("ssid")?.as_str()?;
    let password = value.get("password")?.as_str()?;
    start_join(wifi, started, ssid, password)
}

fn stop_wifi(wifi: &mut EspWifi, started: &mut bool) {
    if *started {
        wifi.disconnect().ok();
        if wifi.stop().is_ok() {
            *started = false;
        }
    }
}

#[inline(never)]
fn start_join(wifi: &mut EspWifi, started: &mut bool, ssid: &str, password: &str) -> Option<()> {
    stop_wifi(wifi, started);
    if *started {
        return None;
    }
    let configuration = Configuration::Client(ClientConfiguration {
        ssid: ssid.try_into().ok()?,
        password: password.try_into().ok()?,
        ..Default::default()
    });
    wifi.set_configuration(&configuration).ok()?;
    wifi.start().ok()?;
    *started = true;
    wifi.connect().ok()
}

fn current_ip(wifi: &mut EspWifi, joining: Option<&Joining>) -> Option<String> {
    if !wifi.is_up().ok()? {
        return None;
    }
    if let Some(job) = joining {
        if wifi.driver_mut().get_ap_info().ok()?.ssid.as_str() != job.ssid {
            return None;
        }
    }
    let ip = wifi.sta_netif().get_ip_info().ok()?.ip;
    (!ip.is_unspecified()).then(|| ip.to_string())
}

fn main() -> ! {
    esp_idf_svc::sys::link_patches();
    #[cfg(feature = "ota")]
    {
        std::hint::black_box(OTA_MARKER);
        ota::watch_boot();
    }
    #[cfg(any(feature = "ota", feature = "atk"))]
    {
        if !device_config::init() { unsafe { esp_idf_svc::sys::esp_restart() } }
    }

    let peripherals = Peripherals::take().expect("failed to take ESP-IDF peripherals");

    // 蓝牙先启动，扫码后立即可被发现；外设初始化在后面。
    let (sender, receiver) = mpsc::channel::<Command>();
    let _ble_ok = ble::start(sender.clone());

    #[cfg(feature = "atk")]
    let (mut led, xl8574_ok, mut pump, mut servo, mut bowl_pump) = (
        Led(PinDriver::output(peripherals.pins.gpio1).expect("GPIO1")), false, Pump, Servo, Pump,
    );
    #[cfg(not(feature = "atk"))]
    let (mut led, mut xl8574, xl8574_ok, mut pump, mut servo, mut bowl_pump, boot_btn) = {
        // ---- WS2812B LED on GPIO48 ----
        let mut led = Led::new(peripherals.rmt.channel0, peripherals.pins.gpio48)
            .expect("failed to init WS2812B LED");
        led.set_color(&Color::GREEN).expect("failed to set LED color");

        // ---- I2C bus init & scan on IO41(SDA) / IO42(SCL) ----
        use esp_idf_hal::i2c::{self, I2cDriver};
        use esp_idf_hal::units::Hertz;

        let i2c_config = i2c::config::Config::new().baudrate(Hertz(100_000));
        let i2c = I2cDriver::new(
            peripherals.i2c0,
            peripherals.pins.gpio41,
            peripherals.pins.gpio42,
            &i2c_config,
        )
        .expect("failed to init I2C");

        let mut xl8574 = Xl8574::from_driver(i2c).expect("failed to init XL8574 from I2C");

        // ---- Fresh water pump PWM on IO2 ----
        let pump = Pump::new(
            peripherals.ledc.channel0,
            peripherals.ledc.timer0,
            peripherals.pins.gpio2,
        )
        .expect("failed to init fresh water pump PWM");

        // ---- Drain servo PWM on IO21 (timer1, channel1) ----
        let servo = Servo::new(
            peripherals.ledc.channel1,
            peripherals.ledc.timer1,
            peripherals.pins.gpio21,
        )
        .expect("failed to init drain servo PWM");

        // ---- Bowl circulation pump PWM on IO1 (timer2, channel2) ----
        let bowl_pump = Pump::new(
            peripherals.ledc.channel2,
            peripherals.ledc.timer2,
            peripherals.pins.gpio1,
        )
        .expect("failed to init bowl pump PWM");

        // =====================================================
        // Startup: I2C bus scan — report first device address
        // =====================================================
        // Scan: GREEN blinks = tens digit, RED blinks = ones digit (decimal)
        let first_addr = xl8574
            .scan()
            .unwrap_or(0)
            .trailing_zeros(); // addr of lowest set bit; 128 if none found

        let device_count = if first_addr < 128 {
            let addr = first_addr as u8;
            let tens = addr / 10;
            let ones = addr % 10;

            for _ in 0..tens {
                led.set_color(&Color::GREEN).ok();
                sleep(Duration::from_millis(300));
                led.set_color(&Color::OFF).ok();
                sleep(Duration::from_millis(300));
            }
            sleep(Duration::from_millis(800));

            for _ in 0..ones {
                led.set_color(&Color::RED).ok();
                sleep(Duration::from_millis(300));
                led.set_color(&Color::OFF).ok();
                sleep(Duration::from_millis(300));
            }
            sleep(Duration::from_millis(800));
            1u32
        } else {
            led.set_color(&Color::RED).ok();
            sleep(Duration::from_millis(1500));
            led.set_color(&Color::OFF).ok();
            sleep(Duration::from_millis(500));
            0u32
        };

        // 2) Check XL8574 specifically
        let xl8574_ok = if device_count > 0 {
            match xl8574.read_pin(PIN_KEY_USER1) {
                Ok(v) => {
                    let c = if v { &Color::BLUE } else { &Color::GREEN };
                    for _ in 0..2 {
                        led.set_color(c).ok();
                        sleep(Duration::from_millis(200));
                        led.set_color(&Color::OFF).ok();
                        sleep(Duration::from_millis(200));
                    }
                    true
                }
                Err(_) => {
                    for _ in 0..3 {
                        led.set_color(&Color::RED).ok();
                        sleep(Duration::from_millis(500));
                        led.set_color(&Color::OFF).ok();
                        sleep(Duration::from_millis(500));
                    }
                    false
                }
            }
        } else {
            for _ in 0..3 {
                led.set_color(&Color::RED).ok();
                sleep(Duration::from_millis(500));
                led.set_color(&Color::OFF).ok();
                sleep(Duration::from_millis(500));
            }
            false
        };

        if xl8574_ok {
            println!("Petsoul firmware started — XL8574 OK");
            println!("  - KEY_USER1  (P7): press to pump water 10s");
            println!("  - KEY_USER2  (P3): press to toggle drain");
            println!("  - TANK_LOW   (P4): fresh water tank empty -> alarm, block pump");
            println!("  - DIRTY_FULL (P6): dirty water tank full  -> flash LED + beep, block pump");
        } else {
            println!("Petsoul firmware started — XL8574 NOT FOUND, using BOOT button (IO0)");
        }

        // ---- Fallback: BOOT button on IO0 (active LOW, external pull-up) ----
        let mut boot_btn = PinDriver::input(peripherals.pins.gpio0)
            .expect("failed to init BOOT button");
        boot_btn.set_pull(Pull::Up).ok();

        (led, xl8574, xl8574_ok, pump, servo, bowl_pump, boot_btn)
    };

    // ---- WiFi：配网时按 App 下发的凭据连接路由器 ----
    let sysloop = EspSystemEventLoop::take().expect("failed to take system event loop");
    let nvs = EspDefaultNvsPartition::take().ok();
    let counter_store = nvs
        .clone()
        .and_then(|partition| EspNvs::new(partition, "petsoul", true).ok());
    // IDF 默认会输出所连接的网络名。
    unsafe {
        use esp_idf_svc::sys::*;
        esp_log_level_set(c"wifi".as_ptr(), esp_log_level_t_ESP_LOG_ERROR);
        esp_log_level_set(c"esp_netif_handlers".as_ptr(), esp_log_level_t_ESP_LOG_WARN);
    }
    let mut wifi = EspWifi::new(peripherals.modem, sysloop, nvs).expect("failed to init WiFi");
    // 禁止驱动自动保存未验证的明文凭据，只在拿到 IP 后持久化加密配置。
    let ram_only = unsafe {
        use esp_idf_svc::sys::*;
        esp_wifi_set_storage(wifi_storage_t_WIFI_STORAGE_RAM) == 0
    };
    let mut profile = load_profile(counter_store.as_ref());
    let mut next_retry = Instant::now();
    #[cfg(feature = "ota")]
    let ota_ok = ota::start(sender.clone());
    let _lan_ok = lan::start(sender);
    #[cfg(feature = "ota")]
    let mut gate = ota::Gate::default();
    let mut wifi_started = false;
    let mut counters = load_counters(counter_store.as_ref());
    let mut sim = sim::Sim::new();
    let mut photos = photo::PhotoStore::new();
    #[cfg(feature = "atk")]
    let _stream_ok = stream::start();
    let mut simulated = cfg!(feature = "atk") || load_simulated(counter_store.as_ref());
    println!(
        "[INFO] 传感器与饮水量仿真：{}",
        if simulated { "开启" } else { "关闭" }
    );

    // ---- State tracking ----
    let mut state = DeviceState::default();
    let mut prev_dirty_full = false;
    let mut prev_tank_low = false;
    let mut flash_tick: u8 = 0;
    #[cfg(not(feature = "atk"))]
    let mut key1_prev = false;
    #[cfg(not(feature = "atk"))]
    let mut key2_prev = false;
    #[cfg(not(feature = "atk"))]
    let mut boot_prev = false;
    let mut joining: Option<Joining> = None;
    let mut acks: Vec<(String, Option<String>, Option<lan::Reply>)> = Vec::new();
    let mut last_published: Option<String> = None;
    let mut heartbeat: u32 = 0;
    let mut uptime_ticks: u32 = 0;
    let mut last_scan_tick: Option<u32> = None;
    let mut last_counters_tick: u32 = 0;
    let mut last_state_tick: u32 = 0;
    let mut photo_tick: Option<u32> = None;

    loop {
        #[cfg(feature = "ota")]
        if uptime_ticks == 0 {
            let safe = pump.stop().is_ok() && bowl_pump.stop().is_ok() && servo.stop().is_ok();
            ota::confirm(
                safe && _ble_ok && _lan_ok && ota_ok && ram_only && counter_store.is_some()
                    && (xl8574_ok || (cfg!(feature = "ota-lab") && simulated)),
                || profile.as_deref().and_then(open_profile).is_some(),
            );
        }

        #[cfg(feature = "ota-lab")]
        if uptime_ticks == 0 { cloud::start(); }

        // 每轮按截止时间补足睡眠，外设读写耗时不再把 tick 计时整体拉长。
        let tick_started = Instant::now();
        uptime_ticks += 1;

        // =====================================================
        // 传感器：污水箱满 (P6) 与净水箱缺水 (P4)
        // =====================================================
        let mut tank_low = false;
        let mut dirty_full = false;
        if simulated {
            // 液位与流量传感器还没接：水位、流量和饮水量都由仿真给出。
            sim.tick();
            tank_low = sim.tank_low();
            dirty_full = sim.dirty_full();
        }
        #[cfg(not(feature = "atk"))]
        if !simulated && xl8574_ok {
            // P6 = LOW when water touches the high sensor (FULL)
            dirty_full = match xl8574.read_pin(PIN_DIRTY_FULL) {
                Ok(v) => !v,
                Err(e) => {
                    println!("[ERROR] I2C read P6 failed: {e:?}");
                    false
                }
            };
            tank_low = match xl8574.read_pin(PIN_TANK_LOW) {
                Ok(v) => v,
                Err(e) => {
                    println!("[ERROR] I2C read P4 failed: {e:?}");
                    false
                }
            };
        }
        let alarm = tank_low || dirty_full;
        #[cfg(feature = "ota")]
        if alarm || !simulated || state.wifi_ip.is_none() {
            gate.cancel();
        }
        #[cfg(feature = "ota")]
        let mut locked = gate.locked();
        #[cfg(not(feature = "ota"))]
        let locked = false;

        // 仿真：净水箱水位低时自动补水，真实设备也是这么做的。
        if !locked && simulated && sim.needs_refill() && !alarm && state.pump_ticks == 0 && state.exchange.is_none() {
            state.pump_ticks = PUMP_DEFAULT_SECONDS * TICKS_PER_SEC;
            pump.start().ok();
            counters.pump_runs += 1;
            counters.dirty = true;
            println!(
                "[INFO] 仿真：净水箱水位 {}%，自动补水 {PUMP_DEFAULT_SECONDS} 秒",
                sim.tank_percent()
            );
        }

        if dirty_full && !prev_dirty_full {
            println!("[ALARM] 污水箱已满，请及时清理");
            #[cfg(not(feature = "atk"))]
            beep(&mut xl8574);
            flash_tick = 0;
        }
        prev_dirty_full = dirty_full;
        if tank_low && !prev_tank_low {
            println!("[ALARM] 净水箱缺水，请加水");
        }
        prev_tank_low = tank_low;

        // =====================================================
        // 按键：边沿触发，不再阻塞等待松手
        // =====================================================
        #[cfg(not(feature = "atk"))]
        if xl8574_ok {
            let key1 = xl8574.read_pin(PIN_KEY_USER1).unwrap_or(false);
            let key2 = xl8574.read_pin(PIN_KEY_USER2).unwrap_or(false);

            if !locked && key1 && !key1_prev {
                if alarm {
                    println!("[ALARM] 水位告警，禁止供水！");
                    beep(&mut xl8574);
                } else if state.pump_ticks == 0 {
                    println!("[INFO] 按键触发供水，清水泵启动 {PUMP_DEFAULT_SECONDS} 秒");
                    state.pump_ticks = PUMP_DEFAULT_SECONDS * TICKS_PER_SEC;
                    pump.start().ok();
                    counters.pump_runs += 1;
                    counters.dirty = true;
                }
            }

            if !locked && key2 && !key2_prev {
                let error = apply_action(
                    Action::Drain { open: !state.drain_open },
                    &mut state,
                    &mut counters,
                    alarm,
                    &mut pump,
                    &mut bowl_pump,
                    &mut servo,
                );
                if let Some(error) = error {
                    println!("[WARN] 排水切换被拒绝：{error}");
                }
            }

            key1_prev = key1;
            key2_prev = key2;
        } else {
            let pressed = boot_btn.is_low();
            if !locked && pressed && !boot_prev && state.pump_ticks == 0 {
                println!("[INFO] BOOT 按键触发供水，清水泵启动 {PUMP_DEFAULT_SECONDS} 秒");
                state.pump_ticks = PUMP_DEFAULT_SECONDS * TICKS_PER_SEC;
                pump.start().ok();
                counters.pump_runs += 1;
                counters.dirty = true;
            }
            boot_prev = pressed;
        }

        // =====================================================
        // 远程命令（BLE 与 LAN 入队，主循环执行）
        // =====================================================
        while let Ok(command) = receiver.try_recv() {
            match command {
                #[cfg(feature = "ota")]
                Command::Upgrade(request) => {
                    if joining.is_some() || !gate.ready(&state, simulated, alarm) {
                        let _ = request.send(Err("BUSY"));
                        continue;
                    }
                    if bowl_pump.stop().is_err() || pump.stop().is_err() || servo.stop().is_err() {
                        let _ = request.send(Err("UNAVAILABLE"));
                        continue;
                    }
                    state.flow_ticks = 0;
                    save_counters(counter_store.as_ref(), &mut counters);
                    gate.grant(request);
                    locked = gate.locked();
                }
                Command::Provision {
                    request_id,
                    ssid,
                    password,
                } => {
                    let sealed = seal_profile(&ssid, &password);
                    if locked || joining.is_some() || !ram_only || sealed.is_none() ||
                        start_join(&mut wifi, &mut wifi_started, &ssid, &password).is_none()
                    {
                        ble::respond_provision(&request_id, &ssid, false, None, Some("设备暂时无法配网，请稍后重试"));
                        continue;
                    }
                    state.wifi_ip = None;
                    joining = Some(Joining {
                        request_id,
                        ssid,
                        started: uptime_ticks,
                        profile: sealed.unwrap(),
                    });
                }
                Command::Control { request_id, action, reply } => {
                    if reply.as_ref().is_some_and(lan::Reply::expired) {
                        continue;
                    }
                    if locked && !matches!(action, Action::Status) {
                        acks.push((request_id, Some("正在升级固件，请稍后再试".into()), reply));
                        continue;
                    }
                    if matches!(action, Action::WifiScan) {
                        // 扫描会阻塞主循环数秒：配网、供水、排水进行中一律拒绝。
                        let refusal = if joining.is_some() {
                            Some("设备正在连接 WiFi，请稍后再试".to_string())
                        } else if state.pump_ticks > 0 || state.drain_ticks > 0 {
                            Some("设备正在供水或排水，请稍后再试".to_string())
                        } else if last_scan_tick
                            .map_or(false, |tick| uptime_ticks - tick < SCAN_MIN_GAP_TICKS)
                        {
                            Some("扫描太频繁，请稍后再试".to_string())
                        } else {
                            None
                        };
                        let (networks, error) = match refusal {
                            Some(reason) => (Value::Null, Some(reason)),
                            None => {
                                let scan_started = Instant::now();
                                let outcome = scan_networks(&mut wifi, &mut wifi_started);
                                // 阻塞期间流逝的时间计入开机时长，循环泵计时同步扣减
                                let lost = (scan_started.elapsed().as_millis() / 100) as u32;
                                uptime_ticks += lost;
                                if state.flow_ticks > 0 {
                                    state.flow_ticks = state.flow_ticks.saturating_sub(lost);
                                    if state.flow_ticks == 0 {
                                        bowl_pump.stop().ok();
                                        println!("[INFO] 流动水结束，循环泵停止");
                                    }
                                }
                                last_scan_tick = Some(uptime_ticks);
                                match outcome {
                                    Ok(list) => (Value::Array(list), None),
                                    Err(reason) => (Value::Null, Some(reason)),
                                }
                            }
                        };
                        ble::publish_scan(&request_id, networks, error.as_deref());
                        continue;
                    }
                    match action {
                        Action::Sim { on } => {
                            if cfg!(feature = "atk") && !on {
                                acks.push((request_id, Some("开发板仅支持模拟水路".into()), reply));
                                continue;
                            }
                            if simulated != on {
                                simulated = on;
                                save_simulated(counter_store.as_ref(), simulated);
                                println!(
                                    "[INFO] 传感器与饮水量仿真：{}",
                                    if simulated { "开启" } else { "关闭" }
                                );
                            }
                            acks.push((request_id, None, reply));
                        }
                        Action::PhotoList => {
                            if reply.is_none() {
                                photo_tick = Some(uptime_ticks);
                            }
                            let list: Vec<Value> = photos
                                .list()
                                .into_iter()
                                .map(|(id, uptime, bytes)| {
                                    json!({
                                        "id": id,
                                        "uptime": uptime,
                                        "bytes": bytes,
                                        "width": photo::PHOTO_WIDTH,
                                        "height": photo::PHOTO_HEIGHT,
                                    })
                                })
                                .collect();
                            lan::publish_reply(reply, &request_id, "photos", Value::Array(list), None);
                        }
                        Action::Photo { id, index } => {
                            if reply.is_none() {
                                photo_tick = Some(uptime_ticks);
                            }
                            #[cfg(feature = "atk")]
                            let id = match id {
                                Some(id) => id,
                                None => match photos.capture(uptime_ticks / TICKS_PER_SEC) {
                                    Ok(id) => id,
                                    Err(reason) => {
                                        lan::publish_reply(reply, &request_id, "photo", Value::Null, Some(reason));
                                        continue;
                                    }
                                },
                            };
                            #[cfg(not(feature = "atk"))]
                            let id = id.unwrap_or_else(|| {
                                let id = photos.capture(
                                    uptime_ticks / TICKS_PER_SEC,
                                    sim.tank_percent(),
                                    sim.is_drinking(),
                                );
                                println!("[INFO] 仿真抓拍 #{id}");
                                id
                            });
                            #[cfg(feature = "atk")]
                            let chunk = photos.chunk(id, index, reply.is_some());
                            #[cfg(not(feature = "atk"))]
                            let chunk = photos.chunk(id, index);
                            match chunk {
                                Some((total, uptime, data)) => lan::publish_reply(
                                    reply,
                                    &request_id,
                                    "photo",
                                    json!({
                                        "id": id,
                                        "index": index,
                                        "total": total,
                                        "width": photo::PHOTO_WIDTH,
                                        "height": photo::PHOTO_HEIGHT,
                                        "format": photo::FORMAT,
                                        "encoding": "base64",
                                        "uptime": uptime,
                                        "data": proto::to_base64(&data),
                                    }),
                                    None,
                                ),
                                None => lan::publish_reply(
                                    reply,
                                    &request_id,
                                    "photo",
                                    Value::Null,
                                    Some("没有这张照片"),
                                ),
                            }
                        }
                        other => {
                            let error = apply_action(
                                other,
                                &mut state,
                                &mut counters,
                                alarm,
                                &mut pump,
                                &mut bowl_pump,
                                &mut servo,
                            );
                            acks.push((request_id, error, reply));
                        }
                    }
                }
            }
        }

        // =====================================================
        // 执行器计时
        // =====================================================
        if state.pump_ticks > 0 {
            state.pump_ticks -= 1;
            counters.pump_ticks += 1;
            counters.dirty = true;
            if simulated {
                sim.pump_ml(4);
            }
            if state.pump_ticks == 0 {
                pump.stop().ok();
                println!("[INFO] 供水完成");
                if matches!(state.exchange, Some(Exchange::Filling)) {
                    state.exchange = None;
                    println!("[INFO] 换水完成");
                }
                state.flow_ticks = FLOW_TICKS_MAX;
                bowl_pump.start().ok();
                println!("[INFO] 流动水启动，循环泵运行 {} 分钟", FLOW_TICKS_MAX / 600);
            }
        }
        if alarm && state.pump_ticks > 0 {
            state.pump_ticks = 0;
            pump.stop().ok();
            state.exchange = None;
            println!("[ALARM] 水位告警，停止供水");
        }

        if state.drain_ticks > 0 {
            state.drain_ticks -= 1;
            counters.drain_ticks += 1;
            counters.dirty = true;
            if simulated {
                sim.drain_ml(6);
            }
            if state.drain_ticks == 0 {
                bowl_pump.stop().ok();
                match state.exchange {
                    Some(Exchange::Draining { fill_seconds }) => {
                        // 换水：先关排水阀，再自动补水
                        servo.rotate_ccw().ok();
                        sleep(SERVO_ROTATE_DURATION);
                        servo.stop().ok();
                        state.drain_open = false;
                        if alarm {
                            state.exchange = None;
                            println!("[ALARM] 水位告警，换水中止，未补水");
                        } else {
                            state.pump_ticks = fill_seconds * TICKS_PER_SEC;
                            state.exchange = Some(Exchange::Filling);
                            pump.start().ok();
                            counters.pump_runs += 1;
                            println!("[INFO] 换水：排水完成，开始补水 {fill_seconds} 秒");
                        }
                    }
                    _ => println!("[INFO] 排水完成，循环泵停止"),
                }
            }
        } else if state.flow_ticks > 0 {
            state.flow_ticks -= 1;
            counters.flow_ticks += 1;
            counters.dirty = true;
            if state.flow_ticks == 0 {
                bowl_pump.stop().ok();
                println!("[INFO] 流动水结束，循环泵停止");
            }
        }

        if uptime_ticks % COUNTER_SAVE_TICKS == 0 {
            save_counters(counter_store.as_ref(), &mut counters);
        }

        // =====================================================
        // LED：告警优先，其次远程覆盖，最后自动状态色
        // =====================================================
        let light = if dirty_full {
            flash_tick = flash_tick.wrapping_add(1);
            if flash_tick < 3 {
                led.set_color(&Color::RED).ok();
            } else if flash_tick < 6 {
                led.set_color(&Color::OFF).ok();
            } else {
                flash_tick = 0;
            }
            "alarm"
        } else if alarm {
            led.set_color(&Color::RED).ok();
            "alarm"
        } else {
            let mode = match state.light_override.as_deref() {
                Some(mode) => mode,
                None if cfg!(feature = "atk") => "white",
                None if state.pump_ticks > 0 => "blue",
                None if state.drain_ticks > 0 => "amber",
                None => "green",
            };
            led.set_color(&color_for(mode)).ok();
            mode
        };

        // =====================================================
        // 配网：轮询 WiFi 连接结果，不阻塞主循环
        // =====================================================
        let was_online = state.wifi_ip.is_some();
        state.wifi_ip = if wifi_started {
            current_ip(&mut wifi, joining.as_ref())
        } else {
            None
        };
        if let Some(job) = joining.take() {
            if let Some(ip) = state.wifi_ip.as_deref() {
                if counter_store.is_some() && save_profile(&job.profile) {
                    profile = Some(job.profile);
                    ble::respond_provision(&job.request_id, &job.ssid, true, Some(ip), None);
                } else {
                    state.wifi_ip = None;
                    stop_wifi(&mut wifi, &mut wifi_started);
                    // 保留上次成功配网的密文，下一轮按原来的重连策略恢复。
                    next_retry = Instant::now();
                    ble::respond_provision(
                        &job.request_id,
                        &job.ssid,
                        false,
                        None,
                        Some("PROFILE_SAVE_FAILED"),
                    );
                }
            } else if uptime_ticks.wrapping_sub(job.started) >= WIFI_JOIN_TIMEOUT_TICKS {
                stop_wifi(&mut wifi, &mut wifi_started);
                next_retry = Instant::now();
                ble::respond_provision(
                    &job.request_id,
                    &job.ssid,
                    false,
                    None,
                    Some("设备无法连接 WiFi，请检查密码和 2.4GHz 网络"),
                );
            } else {
                joining = Some(job);
            }
        } else if state.wifi_ip.is_none() && ram_only && (was_online || Instant::now() >= next_retry) {
            if let Some(sealed) = profile.as_deref() {
                let _ = reconnect(&mut wifi, &mut wifi_started, sealed);
            }
            next_retry = Instant::now() + RETRY_INTERVAL;
        }

        // =====================================================
        #[cfg(feature = "ota-lab")]
        cloud::available(state.wifi_ip.is_some() && !gate.locked());
        // 状态上报：变化、控制回执或心跳
        // =====================================================
        // 指令回执里一定带最新计数；平时每 5 秒带一次
        let include_counters = !acks.is_empty()
            || uptime_ticks.wrapping_sub(last_counters_tick) >= COUNTER_REPORT_TICKS;
        if include_counters {
            last_counters_tick = uptime_ticks;
        }
        let snapshot = state_json(
            &state,
            &counters,
            if simulated { Some(&sim) } else { None },
            include_counters,
            tank_low,
            dirty_full,
            alarm,
            light,
            uptime_ticks,
        );
        #[cfg(feature = "ota")]
        let snapshot = {
            let mut snapshot = snapshot;
            snapshot["ota"] = gate.status(&state, simulated, alarm);
            snapshot
        };
        #[cfg(feature = "atk")]
        let snapshot = photos.status(snapshot);
        #[cfg(feature = "ota-lab")]
        cloud::publish_telemetry(&snapshot);
        let text = snapshot.to_string();
        let changed = last_published.as_deref() != Some(text.as_str());
        heartbeat += 1;

        let mut acknowledged = false;
        for (request_id, error, reply) in acks.drain(..) {
            if let Some(reply) = reply {
                reply.send(&request_id, "state", snapshot.clone(), error.as_deref());
                continue;
            }
            ble::publish_state(&snapshot, Some(&request_id), error.as_deref());
            acknowledged = true;
            last_state_tick = uptime_ticks;
        }
        // 照片传输期间只发回执，不发常规状态，避免照片分段排在状态后面。
        let photo_quiet = photo_tick.is_some_and(|tick| uptime_ticks.wrapping_sub(tick) < PHOTO_QUIET_TICKS);
        let due = changed && uptime_ticks.wrapping_sub(last_state_tick) >= STATE_MIN_GAP_TICKS;
        if (due || heartbeat >= STATE_HEARTBEAT_TICKS) && !acknowledged && !photo_quiet {
            ble::publish_state(&snapshot, None, None);
            heartbeat = 0;
            last_state_tick = uptime_ticks;
        }
        if changed {
            last_published = Some(text);
        }

        let elapsed = tick_started.elapsed();
        if elapsed < POLL_INTERVAL {
            sleep(POLL_INTERVAL - elapsed);
        }
    }
}

/// Trigger 3 short beeps on the buzzer (XL8574 P0, active LOW).
#[cfg(not(feature = "atk"))]
fn beep(xl8574: &mut Xl8574) {
    for _ in 0..BEEP_COUNT {
        let _ = xl8574.write_pin(PIN_BUZZER, false); // LOW = buzzer on
        sleep(Duration::from_millis(BEEP_ON_MS));
        let _ = xl8574.write_pin(PIN_BUZZER, true); // HIGH = buzzer off
        sleep(Duration::from_millis(BEEP_OFF_MS));
    }
}
