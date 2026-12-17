import DeviceLAN
import Foundation
import Testing

@Suite("Water LAN credentials")
struct DeviceCredentialTests {
    private let token = Data(repeating: 0xAB, count: 32)

    @Test("Only private IPv4 addresses and 32-byte tokens form credentials")
    func validation() throws {
        for ip in ["10.0.0.2", "172.16.0.1", "172.31.255.254", "192.168.1.20"] {
            #expect(DeviceCredential(ip: ip, token: token) != nil)
        }
        for ip in ["8.8.8.8", "172.15.255.255", "172.32.0.1", "127.0.0.1", "not-an-ip"] {
            #expect(DeviceCredential(ip: ip, token: token) == nil)
        }
        #expect(DeviceCredential(ip: "192.168.1.20", token: Data()) == nil)
        #expect(DeviceCredential(ip: "192.168.1.20", token: Data(count: 31)) == nil)
        #expect(
            DeviceCredential(
                ip: "192.168.1.20",
                tokenHex: String(repeating: "AB", count: 32)
            )?.tokenHex == String(repeating: "ab", count: 32)
        )
        #expect(DeviceCredential(ip: "192.168.1.20", tokenHex: "AB") == nil)
    }

    @Test("Credentials never expose the token in their description")
    func redactedDescription() throws {
        let credential = try #require(
            DeviceCredential(ip: "192.168.1.20", token: token)
        )
        #expect(credential.description.contains("192.168.1.20"))
        #expect(credential.description.contains("<redacted>"))
        #expect(!credential.description.contains(credential.tokenHex))
    }
}
