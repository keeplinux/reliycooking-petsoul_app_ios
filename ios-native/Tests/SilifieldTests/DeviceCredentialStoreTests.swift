import DeviceLAN
import Foundation
import Testing

@Suite("Keychain LAN credential store")
struct DeviceCredentialStoreTests {
    private func store() -> (KeychainDeviceCredentialStore, String) {
        let service = "com.pawlink.silifield.tests.lan.\(UUID().uuidString)"
        return (KeychainDeviceCredentialStore(service: service), service)
    }

    @Test("Credentials round-trip, update in place, and remain account-scoped")
    func roundTrip() throws {
        let (store, _) = store()
        let first = try #require(
            DeviceCredential(
                ip: "192.168.1.20",
                tokenHex: String(repeating: "ab", count: 32)
            )
        )
        let updated = try #require(
            DeviceCredential(
                ip: "192.168.1.21",
                tokenHex: String(repeating: "cd", count: 32)
            )
        )
        let otherAccount = try #require(
            DeviceCredential(
                ip: "10.0.0.5",
                tokenHex: String(repeating: "ef", count: 32)
            )
        )
        let sn = "WATER-0001"
        defer {
            try? store.remove(accountID: "demo:local", sn: sn)
            try? store.remove(accountID: "other:account", sn: sn)
        }

        #expect(try store.credential(accountID: "demo:local", sn: sn) == nil)
        #expect(try store.save(first, accountID: "demo:local", sn: sn))
        #expect(try store.credential(accountID: "demo:local", sn: sn) == first)

        #expect(try !store.save(updated, accountID: "demo:local", sn: sn))
        #expect(try store.credential(accountID: "demo:local", sn: sn) == updated)

        #expect(try store.save(otherAccount, accountID: "other:account", sn: sn))
        #expect(try store.credential(accountID: "other:account", sn: sn) == otherAccount)
        #expect(try store.credential(accountID: "demo:local", sn: sn) == updated)

        try store.remove(accountID: "demo:local", sn: sn)
        #expect(try store.credential(accountID: "demo:local", sn: sn) == nil)
        #expect(try store.credential(accountID: "other:account", sn: sn) == otherAccount)
    }

    @Test("Invalid account or serial identities are rejected before Keychain access")
    func invalidIdentity() throws {
        let (store, _) = store()
        let credential = try #require(
            DeviceCredential(
                ip: "192.168.1.20",
                tokenHex: String(repeating: "ab", count: 32)
            )
        )
        #expect(throws: DeviceCredentialStoreError.invalidIdentity) {
            try store.save(credential, accountID: "", sn: "WATER-0001")
        }
        #expect(throws: DeviceCredentialStoreError.invalidIdentity) {
            try store.save(credential, accountID: "demo:local", sn: "bad serial")
        }
    }
}
