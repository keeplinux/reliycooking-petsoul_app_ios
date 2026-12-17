import Foundation

public enum PairingErrorCode: String, Hashable, Sendable {
    case permission
    case disabled
    case unsupported
    case cancelled
    case discovery
    case connection
    case identity
    case disconnected
    case invalid
    case invalidInput
    case profile
    case network
    case timeout
    case send
}

public struct PairingError: Error, LocalizedError, Equatable, Sendable {
    public let code: PairingErrorCode
    public let message: String

    public init(_ code: PairingErrorCode) {
        self.code = code
        switch code {
        case .permission:
            message = "请在系统设置中允许本 App 使用蓝牙，然后重试"
        case .disabled:
            message = "请在系统设置中开启蓝牙后重试"
        case .unsupported:
            message = "请换用支持蓝牙的 iPhone 后重试。"
        case .cancelled:
            message = "已取消连接，可重新选择设备"
        case .discovery:
            message = "未找到对应的饮水舱，请确认设备已进入配网模式并靠近手机"
        case .connection:
            message = "未能连接蓝牙，请将手机靠近设备后重试"
        case .identity:
            message = "蓝牙设备身份与机身二维码不匹配"
        case .disconnected:
            message = "蓝牙已断开，请重新连接设备"
        case .invalid:
            message = "设备回执校验失败，请确认机身二维码与设备一致"
        case .invalidInput:
            message = "请输入有效的 WiFi 名称与密码"
        case .profile:
            message = "设备无法保存 WiFi 配置，请重启饮水舱后重新配网"
        case .network:
            message = "设备未能加入 WiFi，请核对密码和 2.4GHz 网络"
        case .timeout:
            message = "设备联网超时，请检查 WiFi 密码与 2.4GHz 网络"
        case .send:
            message = "配网信息发送失败，请重新连接设备"
        }
    }

    public init(_ code: PairingErrorCode, message: String) {
        self.code = code
        self.message = message
    }

    public var errorDescription: String? { message }
}
