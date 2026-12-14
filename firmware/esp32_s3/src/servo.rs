use esp_idf_hal::gpio::OutputPin;
use esp_idf_hal::ledc::{self, LedcChannel, LedcDriver, LedcTimer, LedcTimerDriver};
use esp_idf_hal::peripheral::Peripheral;
use esp_idf_hal::units::Hertz;

/// Drain servo PWM control via LEDC on IO21.
///
/// 360° continuous-rotation servo (to be confirmed).
///   Stop:     1500 µs pulse (center)
///   Rotate A: ~1200 µs pulse
///   Rotate B: ~1800 µs pulse
///
/// PWM params: 50 Hz, 14-bit resolution → max_duty = 16383.
pub struct Servo<'d> {
    driver: LedcDriver<'d>,
    max_duty: u32,
}

impl<'d> Servo<'d> {
    /// Servo PWM frequency (standard for servos).
    const FREQ: u32 = 50;
    /// Center pulse width in µs (stop for continuous-rotation servo).
    const CENTER_US: u32 = 1500;
    /// Deviation from center for rotation (300 µs ≈ moderate speed).
    const DEVIATION_US: u32 = 300;
    /// PWM period in µs at 50 Hz.
    const PERIOD_US: u32 = 20_000;

    pub fn new<C, T>(
        channel: impl Peripheral<P = C> + 'd,
        timer: impl Peripheral<P = T> + 'd,
        pin: impl Peripheral<P = impl OutputPin> + 'd,
    ) -> Result<Self, esp_idf_sys::EspError>
    where
        C: LedcChannel<SpeedMode = <T as LedcTimer>::SpeedMode>,
        T: LedcTimer + 'd,
    {
        // 必须显式指定分辨率：默认 8 位在 50 Hz 下分频系数约 6250，超出 LEDC 上限，
        // 自动选时钟又会与水泵已占用的 APB 时钟冲突，配置直接返回 ESP_FAIL。
        let timer_config = ledc::config::TimerConfig::new()
            .frequency(Hertz(Self::FREQ))
            .resolution(ledc::config::Resolution::Bits14);
        let timer_driver = LedcTimerDriver::new(timer, &timer_config)
            .map_err(|error| {
                println!("[ERROR] 舵机 LEDC 定时器配置失败: {error:?}");
                error
            })?;
        let driver = LedcDriver::new(channel, timer_driver, pin)
            .map_err(|error| {
                println!("[ERROR] 舵机 LEDC 通道配置失败: {error:?}");
                error
            })?;
        let max_duty = driver.get_max_duty() as u32;

        let mut this = Self { driver, max_duty };
        this.stop()
            .map_err(|error| {
                println!("[ERROR] 舵机初始占空比设置失败: {error:?}");
                error
            })?;
        Ok(this)
    }

    /// Convert a pulse width in µs to duty value.
    fn us_to_duty(&self, us: u32) -> u32 {
        us * self.max_duty / Self::PERIOD_US
    }

    /// Rotate toward drain position.
    pub fn rotate_cw(&mut self) -> Result<(), esp_idf_sys::EspError> {
        let duty = self.us_to_duty(Self::CENTER_US.saturating_sub(Self::DEVIATION_US));
        self.driver.set_duty(duty)
    }

    /// Rotate back toward home position.
    pub fn rotate_ccw(&mut self) -> Result<(), esp_idf_sys::EspError> {
        let duty = self.us_to_duty(Self::CENTER_US.saturating_add(Self::DEVIATION_US));
        self.driver.set_duty(duty)
    }

    /// Stop rotation (center pulse).
    pub fn stop(&mut self) -> Result<(), esp_idf_sys::EspError> {
        let duty = self.us_to_duty(Self::CENTER_US);
        self.driver.set_duty(duty)
    }
}
