import Foundation
import Testing
@testable import SilifieldCore

@Suite("Local device registry")
struct DeviceRegistryTests {
    private func freshDefaults() throws -> UserDefaults {
        let name = "silifield.core.tests.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: name))
        defaults.removePersistentDomain(forName: name)
        return defaults
    }

    private func record(
        sn: String = "WATER-0001",
        ssid: String = "Home 2.4G",
        at date: Date = Date(timeIntervalSince1970: 1_800_000_000)
    ) -> DeviceRecord {
        DeviceRecord(
            sn: sn,
            productId: "smart-water",
            wifiSsid: ssid,
            ip: "192.0.2.19",
            boundAt: date,
            rssi: -48
        )
    }

    @Test("Upsert keeps one account-scoped record and persists it")
    func upsertAndPersistence() throws {
        let defaults = try freshDefaults()
        var registry = DeviceRegistry(defaults: defaults)
        let first = record()
        #expect(registry.upsert(first, for: "demo:local") == .created)
        #expect(registry.devices(for: "demo:local") == [first])

        let updated = record(ssid: "Studio 2.4G")
        #expect(registry.upsert(updated, for: "demo:local") == .updated)
        #expect(registry.devices(for: "demo:local") == [updated])
        #expect(registry.devices(for: "demo:local").count == 1)
        #expect(registry.devices(for: "another:account").isEmpty)

        let reloaded = DeviceRegistry(defaults: defaults)
        #expect(reloaded.devices(for: "demo:local") == [updated])
        #expect(reloaded.devices(for: "another:account").isEmpty)
    }

    @Test("Accounts remain isolated and sorting is newest first")
    func accountIsolationAndOrdering() throws {
        let defaults = try freshDefaults()
        var registry = DeviceRegistry(defaults: defaults)
        let old = record(sn: "WATER-OLD", at: Date(timeIntervalSince1970: 100))
        let new = record(sn: "WATER-NEW", at: Date(timeIntervalSince1970: 200))
        registry.upsert(old, for: "one")
        registry.upsert(new, for: "one")
        registry.upsert(record(sn: "WATER-OTHER"), for: "two")

        #expect(registry.devices(for: "one").map(\.sn) == ["WATER-NEW", "WATER-OLD"])
        #expect(registry.devices(for: "two").map(\.sn) == ["WATER-OTHER"])
        let removed = registry.remove(sn: "WATER-NEW", for: "one")
        #expect(removed)
        #expect(registry.devices(for: "one").map(\.sn) == ["WATER-OLD"])
        let removedMissing = registry.remove(sn: "missing", for: "one")
        #expect(!removedMissing)
        #expect(registry.devices(for: "two").count == 1)
    }

    @Test("Stored device JSON contains no credential fields")
    func noCredentialPersistence() throws {
        let record = record()
        let data = try JSONEncoder().encode(record)
        let object = try #require(
            JSONSerialization.jsonObject(with: data) as? [String: Any]
        )
        #expect(object["token"] == nil)
        #expect(object["password"] == nil)
        #expect(object["key"] == nil)
        #expect(object["sn"] as? String == "WATER-0001")
        #expect(record.displayName == "宠物饮水舱")
    }

    @Test("Reset clears all local accounts")
    func reset() throws {
        let defaults = try freshDefaults()
        var registry = DeviceRegistry(defaults: defaults)
        registry.upsert(record(), for: "one")
        registry.upsert(record(sn: "WATER-2"), for: "two")
        registry.removeAll()
        #expect(registry.devices(for: "one").isEmpty)
        #expect(DeviceRegistry(defaults: defaults).devices(for: "two").isEmpty)
    }
}
