import Foundation

/// The non-secret record of a device that successfully completed local
/// provisioning. It deliberately never contains the QR token or WiFi password.
public struct DeviceRecord: Codable, Hashable, Identifiable, Sendable {
    public let sn: String
    public let productId: String
    public let wifiSsid: String
    public let ip: String
    public let boundAt: Date
    public let rssi: Int?

    public var id: String { sn }

    public init(
        sn: String,
        productId: String,
        wifiSsid: String,
        ip: String,
        boundAt: Date,
        rssi: Int? = nil
    ) {
        self.sn = sn
        self.productId = productId
        self.wifiSsid = wifiSsid
        self.ip = ip
        self.boundAt = boundAt
        self.rssi = rssi
    }

    public var product: DeviceProduct? {
        DeviceProduct(rawValue: productId)
    }

    public var displayName: String {
        product?.displayName ?? productId
    }
}

public enum DeviceRegistryChange: Equatable, Sendable {
    case created
    case updated
}

/// Account-scoped local device records. The account id is a dictionary key, so
/// switching accounts never leaks device ownership to another local account.
public struct DeviceRegistry {
    private let defaults: UserDefaults
    private var recordsByAccount: [String: [DeviceRecord]]

    private static let storageKey = "silifield.native.devices.v1"

    public init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        if let data = defaults.data(forKey: Self.storageKey),
           let decoded = try? JSONDecoder().decode(
               [String: [DeviceRecord]].self,
               from: data
           )
        {
            recordsByAccount = decoded
        } else {
            recordsByAccount = [:]
        }
    }

    public func devices(for accountID: String) -> [DeviceRecord] {
        (recordsByAccount[accountID] ?? []).sorted { lhs, rhs in
            if lhs.boundAt == rhs.boundAt { return lhs.sn < rhs.sn }
            return lhs.boundAt > rhs.boundAt
        }
    }

    @discardableResult
    public mutating func upsert(
        _ record: DeviceRecord,
        for accountID: String
    ) -> DeviceRegistryChange {
        var devices = recordsByAccount[accountID] ?? []
        let existed = devices.contains { $0.sn == record.sn }
        devices.removeAll { $0.sn == record.sn }
        devices.append(record)
        recordsByAccount[accountID] = devices
        persist()
        return existed ? .updated : .created
    }

    @discardableResult
    public mutating func remove(sn: String, for accountID: String) -> Bool {
        guard var devices = recordsByAccount[accountID],
              let index = devices.firstIndex(where: { $0.sn == sn })
        else {
            return false
        }
        devices.remove(at: index)
        recordsByAccount[accountID] = devices
        persist()
        return true
    }

    public mutating func removeAll() {
        recordsByAccount.removeAll()
        defaults.removeObject(forKey: Self.storageKey)
    }

    private func persist() {
        guard let data = try? JSONEncoder().encode(recordsByAccount) else { return }
        defaults.set(data, forKey: Self.storageKey)
    }
}
