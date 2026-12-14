use esp_idf_hal::gpio::OutputPin;
use esp_idf_hal::ledc::{self, LedcChannel, LedcDriver, LedcTimer, LedcTimerDriver};
use esp_idf_hal::peripheral::Peripheral;
use esp_idf_hal::units::Hertz;

/// Fresh water pump PWM control via LEDC on IO2.
///
/// Driven by N-MOSFET low-side switch:
///   high duty = MOSFET on  = pump running
///   low duty  = MOSFET off = pump stopped
pub struct Pump<'d> {
    driver: LedcDriver<'d>,
}

impl<'d> Pump<'d> {
    /// PWM frequency = 1 kHz for DC pump control.
    const FREQ: u32 = 1_000;
    /// Duty cycle at 80 %.
    const DUTY_PERCENT: u8 = 80;

    pub fn new<C, T>(
        channel: impl Peripheral<P = C> + 'd,
        timer: impl Peripheral<P = T> + 'd,
        pin: impl Peripheral<P = impl OutputPin> + 'd,
    ) -> Result<Self, esp_idf_sys::EspError>
    where
        C: LedcChannel<SpeedMode = <T as LedcTimer>::SpeedMode>,
        T: LedcTimer + 'd,
    {
        let timer_config =
            ledc::config::TimerConfig::new().frequency(Hertz(Self::FREQ));
        let timer_driver = LedcTimerDriver::new(timer, &timer_config)?;
        let driver = LedcDriver::new(channel, timer_driver, pin)?;
        Ok(Self { driver })
    }

    pub fn start(&mut self) -> Result<(), esp_idf_sys::EspError> {
        let max_duty = self.driver.get_max_duty();
        let duty = (max_duty as u32 * Self::DUTY_PERCENT as u32 / 100) as u32;
        self.driver.set_duty(duty)
    }

    pub fn stop(&mut self) -> Result<(), esp_idf_sys::EspError> {
        self.driver.set_duty(0)
    }
}
