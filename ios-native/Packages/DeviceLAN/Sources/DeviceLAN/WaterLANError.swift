import Foundation

public enum WaterLANError: Error, LocalizedError, Equatable, Sendable {
    case invalidCredential
    case invalidAddress
    case invalidChallenge
    case requestTooLarge
    case malformedResponse
    case deviceRefused
    case unreachable
    case timedOut
    case cancelled

    public var errorDescription: String? {
        switch self {
        case .invalidCredential:
            "本机没有可用的设备局域网凭据，请重新扫码配网"
        case .invalidAddress:
            "设备地址不是可用的局域网地址"
        case .invalidChallenge:
            "设备没有返回有效的局域网挑战"
        case .requestTooLarge:
            "局域网控制指令内容无效"
        case .malformedResponse:
            "设备回执校验失败，请确认设备与手机处于同一 Wi-Fi"
        case .deviceRefused:
            "设备未能执行这一步，请检查设备状态后重试"
        case .unreachable:
            "未收到局域网设备的有效回执，请确认手机与设备处于同一 Wi-Fi，并允许本 App 访问本地网络"
        case .timedOut:
            "设备没有在 9 秒内回应，请确认设备在线且已允许本 App 访问本地网络"
        case .cancelled:
            "局域网请求已取消"
        }
    }
}
