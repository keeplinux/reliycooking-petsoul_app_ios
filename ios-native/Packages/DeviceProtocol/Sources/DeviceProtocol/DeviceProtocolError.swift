import Foundation

public enum DeviceProtocolError: Error, LocalizedError, Equatable, Sendable {
    case invalidHex
    case invalidKey
    case invalidEnvelope
    case authenticationFailed
    case payloadTooLong
    case invalidFrameLength
    case invalidFrameOrder
    case invalidUTF8
    case randomSourceFailed

    public var errorDescription: String? {
        switch self {
        case .invalidHex, .invalidKey:
            "设备密钥或报文格式错误"
        case .invalidEnvelope:
            "设备回执格式错误"
        case .authenticationFailed:
            "设备回执校验失败"
        case .payloadTooLong:
            "设备报文过长"
        case .invalidFrameLength:
            "设备分片长度错误"
        case .invalidFrameOrder:
            "设备分片顺序错误"
        case .invalidUTF8:
            "设备报文不是有效文本"
        case .randomSourceFailed:
            "无法生成安全随机数"
        }
    }
}
