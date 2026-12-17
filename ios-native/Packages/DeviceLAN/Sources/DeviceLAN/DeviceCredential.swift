import DeviceProtocol
import Foundation
import Network

/// A paired water device's LAN address and 32-byte QR token. The credential is
/// kept in the Keychain, never in the device record shown in the UI.
public struct DeviceCredential: Equatable, Sendable, CustomStringConvertible {
    public let ip: String
    public let token: Data

    public init?(ip: String, token: Data) {
        guard token.count == 32,
              let bytes = Self.ipv4Bytes(ip),
              Self.isPrivateIPv4(bytes)
        else {
            return nil
        }
        self.ip = ip
        self.token = token
    }

    public init?(ip: String, tokenHex: String) {
        guard let data = try? DeviceHex.decode(tokenHex) else { return nil }
        self.init(ip: ip, token: data)
    }

    public var tokenHex: String {
        DeviceHex.encode(token)
    }

    public var description: String {
        "DeviceCredential(ip: \(ip), token: <redacted>)"
    }

    public static func ipv4Bytes(_ address: String) -> Data? {
        guard let parsed = IPv4Address(address) else { return nil }
        let bytes = parsed.rawValue
        return bytes.count == 4 ? bytes : nil
    }

    public static func isPrivateIPv4(_ value: String) -> Bool {
        guard let bytes = ipv4Bytes(value) else { return false }
        return isPrivateIPv4(bytes)
    }

    private static func isPrivateIPv4(_ data: Data) -> Bool {
        let b = Array(data)
        guard b.count == 4 else { return false }
        return b[0] == 10
            || (b[0] == 172 && (16...31).contains(b[1]))
            || (b[0] == 192 && b[1] == 168)
    }
}
