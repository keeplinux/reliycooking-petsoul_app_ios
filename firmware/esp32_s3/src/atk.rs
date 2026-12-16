//! DNESP32S3 没有水路。只有 GPIO1 指示灯连接硬件，其他动作仅推进仿真状态。
use crate::led::Color;
use esp_idf_hal::gpio::{Gpio1, Output, PinDriver};

pub struct Led(pub PinDriver<'static, Gpio1, Output>);
impl Led {
    pub fn set_color(&mut self, color: &Color) -> Result<(), esp_idf_sys::EspError> {
        if color.red | color.green | color.blue == 0 {
            self.0.set_high()
        } else {
            self.0.set_low()
        }
    }
}

pub struct Pump;
impl Pump {
    pub fn start(&mut self) -> Result<(), ()> { Ok(()) }
    pub fn stop(&mut self) -> Result<(), ()> { Ok(()) }
}

pub struct Servo;
impl Servo {
    pub fn rotate_cw(&mut self) -> Result<(), ()> { Ok(()) }
    pub fn rotate_ccw(&mut self) -> Result<(), ()> { Ok(()) }
    pub fn stop(&mut self) -> Result<(), ()> { Ok(()) }
}
