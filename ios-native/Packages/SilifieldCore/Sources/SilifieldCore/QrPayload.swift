import Foundation

/// Product identities carried by a device's factory QR code.
public enum DeviceProduct: String, CaseIterable, Codable, Hashable, Sendable {
    case smartWater = "smart-water"
    case smartFeeder = "smart-feeder"
    case autoLitter = "auto-litter"
    case petCamera = "pet-camera"
    case petTracker = "pet-tracker"

    public var displayName: String {
        switch self {
        case .smartWater: "宠物饮水舱"
        case .smartFeeder: "宠物投食机"
        case .autoLitter: "自动猫砂盆"
        case .petCamera: "宠物摄像头"
        case .petTracker: "宠物定位器"
        }
    }

    public var category: String {
        switch self {
        case .smartWater: "饮水"
        case .smartFeeder: "喂食"
        case .autoLitter: "清洁"
        case .petCamera: "看护"
        case .petTracker: "安全"
        }
    }
}

/// A validated factory QR payload. The device token is secret and must only be
/// used for encrypted device sessions, never written to logs or local records.
public struct QrPayload: Codable, Hashable, Identifiable, Sendable, CustomStringConvertible {
    public let productId: String
    public let sn: String
    public let mac: String
    public let token: String

    public var id: String { sn }

    public init(productId: String, sn: String, mac: String = "", token: String) {
        self.productId = productId
        self.sn = sn
        self.mac = mac
        self.token = token
    }

    public var product: DeviceProduct? {
        DeviceProduct(rawValue: productId)
    }

    public var description: String {
        "QrPayload(productId: \(productId), sn: \(sn), mac: \(mac), token: <redacted>)"
    }

    /// Validates the same fields as the existing Web client and firmware
    /// provisioning contract. Invalid or malformed QR content never produces an
    /// identity with synthesized values.
    public static func parse(_ raw: String) -> QrPayload? {
        guard raw.utf8.count <= 2048 else { return nil }
        guard let data = raw.data(using: .utf8) else { return nil }
        guard let fields = try? JSONDecoder().decode(Fields.self, from: data),
              fields.v == 1,
              let productText = fields.p,
              let product = DeviceProduct(rawValue: productText.trimmingCharacters(in: .whitespacesAndNewlines)),
              let sn = fields.sn,
              isValidSerialNumber(sn),
              let key = fields.key,
              isValidToken(key)
        else {
            return nil
        }
        return QrPayload(
            productId: product.rawValue,
            sn: sn,
            mac: "",
            token: key.lowercased()
        )
    }

    private struct Fields: Decodable {
        let v: Int
        let p: String?
        let sn: String?
        let key: String?
    }

    private static func isValidSerialNumber(_ value: String) -> Bool {
        let scalars = value.unicodeScalars
        guard (4...32).contains(scalars.count) else { return false }
        return scalars.allSatisfy { scalar in
            (48...57).contains(scalar.value)
                || (65...90).contains(scalar.value)
                || scalar.value == 45
        }
    }

    private static func isValidToken(_ value: String) -> Bool {
        let scalars = value.unicodeScalars
        guard scalars.count == 64 else { return false }
        return scalars.allSatisfy { scalar in
            (48...57).contains(scalar.value)
                || (65...70).contains(scalar.value)
                || (97...102).contains(scalar.value)
        }
    }
}
