import Foundation

public struct WifiNetwork: Codable, Hashable, Identifiable, Sendable {
    public let ssid: String
    public let rssi: Int
    public let secure: Bool

    public var id: String { ssid }

    public init(ssid: String, rssi: Int, secure: Bool) {
        self.ssid = ssid
        self.rssi = rssi
        self.secure = secure
    }
}

public struct WifiScanResult: Equatable, Sendable {
    public let networks: [WifiNetwork]
    public let error: String?

    public init(networks: [WifiNetwork], error: String?) {
        self.networks = networks
        self.error = error
    }
}

public struct ProvisionResult: Codable, Hashable, Sendable {
    public let ip: String
    public let ssid: String
    public let boundAt: Date

    public init(ip: String, ssid: String, boundAt: Date) {
        self.ip = ip
        self.ssid = ssid
        self.boundAt = boundAt
    }
}
