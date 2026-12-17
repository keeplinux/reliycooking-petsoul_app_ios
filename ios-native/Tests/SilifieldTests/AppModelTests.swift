import DeviceLAN
import DeviceLink
import Testing
import UIKit
@testable import Silifield
import SilifieldCore

@Suite("Native app model")
@MainActor
struct AppModelTests {
    private func freshDefaults() throws -> UserDefaults {
        let name = "silifield.native.tests.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: name))
        defaults.removePersistentDomain(forName: name)
        return defaults
    }

    @Test("Demo sign-in is persisted and can be cleared")
    func demoAccountPersistence() throws {
        let defaults = try freshDefaults()
        let first = AppModel(defaults: defaults)
        #expect(first.account == nil)

        first.signInWithDemo()
        #expect(first.account == .localDemo)
        #expect(first.account?.id == "demo:local")

        let second = AppModel(defaults: defaults)
        #expect(second.account == .localDemo)

        second.signOut()
        #expect(second.account == nil)
        #expect(AppModel(defaults: defaults).account == nil)
        #expect(second.path.isEmpty)
    }

    @Test("Brand font is available to UIKit and SwiftUI")
    func bundledBrandFont() {
        #expect(UIFont(name: "Huiwen-mincho", size: 16) != nil)
    }

    @Test("Provisioned devices persist without credentials and update in place")
    func devicePersistence() throws {
        let defaults = try freshDefaults()
        let credentialStore = MemoryCredentialStore()
        let app = AppModel(defaults: defaults, credentialStore: credentialStore)
        app.signInWithDemo()
        let payload = QrPayload(
            productId: "smart-water",
            sn: "WATER-0001",
            token: String(repeating: "ab", count: 32)
        )
        let result = ProvisionResult(
            ip: "192.168.1.19",
            ssid: "Studio 2.4G",
            boundAt: Date(timeIntervalSince1970: 1_800_000_000)
        )

        let created = app.recordProvisionedDevice(
            payload: payload,
            result: result,
            rssi: -55
        )
        #expect(created?.sn == "WATER-0001")
        #expect(app.devices.count == 1)
        #expect(app.device(forSN: payload.sn)?.wifiSsid == "Studio 2.4G")
        #expect(app.device(forSN: payload.sn)?.ip == "192.168.1.19")
        #expect(app.device(forSN: payload.sn)?.rssi == -55)
        #expect(app.lanCredential(forSN: payload.sn)?.ip == "192.168.1.19")
        #expect(app.lanCredential(forSN: payload.sn)?.tokenHex == payload.token)

        let reloaded = AppModel(defaults: defaults, credentialStore: credentialStore)
        #expect(reloaded.account == .localDemo)
        #expect(reloaded.devices.count == 1)
        #expect(reloaded.device(forSN: payload.sn)?.wifiSsid == "Studio 2.4G")
        #expect(reloaded.lanCredential(forSN: payload.sn)?.ip == "192.168.1.19")

        let stored = String(
            data: defaults.data(forKey: "silifield.native.devices.v1") ?? Data(),
            encoding: .utf8
        ) ?? ""
        #expect(!stored.contains(payload.token))
        #expect(!stored.contains("password"))

        let updated = ProvisionResult(
            ip: "192.168.1.20",
            ssid: "Studio 5G",
            boundAt: Date(timeIntervalSince1970: 1_800_000_100)
        )
        app.recordProvisionedDevice(payload: payload, result: updated, rssi: 0)
        #expect(app.devices.count == 1)
        #expect(app.device(forSN: payload.sn)?.wifiSsid == "Studio 5G")
        #expect(app.device(forSN: payload.sn)?.rssi == nil)
        #expect(app.lanCredential(forSN: payload.sn)?.ip == "192.168.1.20")

        app.removeDevice(sn: payload.sn)
        #expect(app.devices.isEmpty)
        #expect(app.lanCredential(forSN: payload.sn) == nil)
        #expect(AppModel(defaults: defaults).devices.isEmpty)
    }

    @Test("Provisioning navigation carries only the scanned payload until completion")
    func provisioningNavigation() throws {
        let defaults = try freshDefaults()
        let app = AppModel(defaults: defaults)
        app.signInWithDemo()
        let payload = QrPayload(
            productId: "smart-water",
            sn: "WATER-0001",
            token: String(repeating: "cd", count: 32)
        )

        app.beginProvisioning(payload: payload)
        #expect(app.pendingProvisioningPayload?.sn == payload.sn)
        #expect(app.path.last == .provision)

        app.clearPendingProvisioning()
        #expect(app.pendingProvisioningPayload == nil)

        app.showMothershipAfterProvisioning()
        #expect(app.path == [.mothership])

        let feeder = QrPayload(
            productId: "smart-feeder",
            sn: "FEED-0001",
            token: String(repeating: "ef", count: 32)
        )
        app.path.removeAll()
        app.beginProvisioning(payload: feeder)
        #expect(app.pendingProvisioningPayload == nil)
        #expect(app.path.isEmpty)

        app.signOut()
        #expect(app.devices.isEmpty)
        #expect(app.pendingProvisioningPayload == nil)
    }
}

private final class MemoryCredentialStore: DeviceCredentialStore, @unchecked Sendable {
    private var values: [String: DeviceCredential] = [:]

    func save(
        _ credential: DeviceCredential,
        accountID: String,
        sn: String
    ) throws -> Bool {
        let key = "\(accountID)\u{0}\(sn)"
        let created = values[key] == nil
        values[key] = credential
        return created
    }

    func credential(accountID: String, sn: String) throws -> DeviceCredential? {
        values["\(accountID)\u{0}\(sn)"]
    }

    func remove(accountID: String, sn: String) throws {
        values.removeValue(forKey: "\(accountID)\u{0}\(sn)")
    }
}
