import Foundation

public enum WaterOTAError: Error, LocalizedError, Equatable, Sendable {
    case cancelled
    case invalidPackage
    case busy
    case version
    case write
    case verify
    case unavailable
    case unreachable
    case timedOut
    case commitUnknown
    case invalidResponse

    public var errorDescription: String? {
        switch self {
        case .cancelled:
            "已取消升级。"
        case .invalidPackage:
            "升级包无效，请检查型号、文件和签名。"
        case .busy:
            "设备暂时无法升级，请等待设备空闲并检查告警。"
        case .version:
            "请选择比当前版本更新的固件。"
        case .write:
            "设备写入失败，请检查设备。"
        case .verify:
            "固件校验失败，请重新获取签名包。"
        case .unavailable:
            "设备尚未满足升级条件，请检查 USB 初始化。"
        case .unreachable:
            "无法连接设备，请检查电源和 Wi-Fi。"
        case .timedOut:
            "设备长时间没有回应升级请求。"
        case .commitUnknown:
            "已发送切换指令，但未收到回执。请重新读取设备版本，确认是否已更新。"
        case .invalidResponse:
            "设备升级回执无效。"
        }
    }
}

public struct WaterOTAReceipt: Equatable, Sendable {
    public let build: Int
    public let imageSize: Int

    public init(build: Int, imageSize: Int) {
        self.build = build
        self.imageSize = imageSize
    }
}
