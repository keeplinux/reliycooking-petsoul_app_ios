use esp_idf_hal::gpio::{InputPin, OutputPin};
use esp_idf_hal::i2c::{self, I2c, I2cDriver};
use esp_idf_hal::peripheral::Peripheral;
use esp_idf_hal::units::Hertz;

/// XL8574 I2C IO expander (PCF8574 compatible), address 0x20.
///
/// Pin mapping (from hardware.md):
///   P0 = BUZZER (out), P1 = CAM_PWDN (out), P2 = CAM_RESET (out)
///   P3 = KEY_USER2 (in), P4 = TANK_LOW (in), P5 = TANK_HIGH (in)
///   P6 = DIRTY_FULL (in), P7 = KEY_USER1 (in)
pub struct Xl8574<'d> {
    i2c: I2cDriver<'d>,
    /// Software shadow of the last written output byte.
    /// PCF8574 reads return input pin states, not output latches,
    /// so output state must be tracked in software.
    output_state: u8,
}

impl<'d> Xl8574<'d> {
    const ADDR: u8 = 0x20;

    /// Initial output state:
    ///   P0=1 (buzzer off, active LOW), P1=1 (camera powered down), P2=1 (not in reset),
    ///   P3-P7=1 (input mode with pull-up)
    const INIT_BYTE: u8 = 0xFF;

    #[allow(dead_code)]
    pub fn new<I2C: I2c>(
        i2c_peripheral: impl Peripheral<P = I2C> + 'd,
        sda: impl Peripheral<P = impl InputPin + OutputPin> + 'd,
        scl: impl Peripheral<P = impl InputPin + OutputPin> + 'd,
    ) -> Result<Self, esp_idf_sys::EspError> {
        let config = i2c::config::Config::new().baudrate(Hertz(100_000));
        let i2c = I2cDriver::new(i2c_peripheral, sda, scl, &config)?;
        Self::from_driver(i2c)
    }

    /// Build an Xl8574 from an already-initialized I2cDriver.
    pub fn from_driver(i2c: I2cDriver<'d>) -> Result<Self, esp_idf_sys::EspError> {
        let mut this = Self {
            i2c,
            output_state: Self::INIT_BYTE,
        };
        let _ = this.flush();
        Ok(this)
    }

    /// Scan the I2C bus and return a bitmask of responding addresses (bit N = address N responded).
    pub fn scan(&mut self) -> Result<u128, esp_idf_sys::EspError> {
        let mut mask: u128 = 0;
        for addr in 0..=127 {
            if self.i2c.write(addr, &[], 10).is_ok() {
                mask |= 1 << addr;
            }
        }
        Ok(mask)
    }


    /// Flush current output state to the device.
    fn flush(&mut self) -> Result<(), esp_idf_sys::EspError> {
        self.i2c
            .write(Self::ADDR, &[self.output_state], 100)
    }

    /// Read a single pin (P0-P7). Returns `true` if the pin is HIGH.
    pub fn read_pin(&mut self, pin: u8) -> Result<bool, esp_idf_sys::EspError> {
        let mut buf = [0u8; 1];
        self.i2c.read(Self::ADDR, &mut buf, 100)?;
        Ok((buf[0] & (1 << pin)) != 0)
    }

    /// Set a single output pin (P0-P7) HIGH or LOW.
    /// Preserves the state of all other output pins.
    pub fn write_pin(&mut self, pin: u8, high: bool) -> Result<(), esp_idf_sys::EspError> {
        if high {
            self.output_state |= 1 << pin;
        } else {
            self.output_state &= !(1 << pin);
        }
        self.flush()
    }
}
