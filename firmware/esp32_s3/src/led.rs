use esp_idf_hal::gpio::OutputPin;
use esp_idf_hal::peripheral::Peripheral;
use esp_idf_hal::rmt::RmtChannel;
use ws2812_esp32_rmt_driver::Ws2812Esp32Rmt;
use smart_leds_trait::{SmartLedsWrite, RGB8};

pub struct Color {
    pub red: u8,
    pub green: u8,
    pub blue: u8,
}

impl Color {
    pub const RED: Color = Color { red: 255, green: 0, blue: 0 };
    pub const GREEN: Color = Color { red: 0, green: 255, blue: 0 };
    pub const BLUE: Color = Color { red: 0, green: 0, blue: 255 };
    pub const OFF: Color = Color { red: 0, green: 0, blue: 0 };
}

pub struct Led<'d> {
    ws2812: Ws2812Esp32Rmt<'d>,
}

impl<'d> Led<'d> {
    pub fn new<C: RmtChannel>(
        rmt_channel: impl Peripheral<P = C> + 'd,
        pin: impl Peripheral<P = impl OutputPin> + 'd,
    ) -> Result<Self, ws2812_esp32_rmt_driver::Ws2812Esp32RmtDriverError> {
        let ws2812 = Ws2812Esp32Rmt::new(rmt_channel, pin)?;
        Ok(Self { ws2812 })
    }

    pub fn set_color(
        &mut self,
        color: &Color,
    ) -> Result<(), ws2812_esp32_rmt_driver::Ws2812Esp32RmtDriverError> {
        self.ws2812
            .write(core::iter::once(RGB8::new(color.red, color.green, color.blue)))
    }
}
