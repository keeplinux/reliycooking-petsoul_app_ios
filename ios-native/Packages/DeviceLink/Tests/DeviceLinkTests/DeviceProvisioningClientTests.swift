import DeviceLink
import DeviceProtocol
import Foundation
import SilifieldCore
import Testing

@Suite("Device provisioning engine")
@MainActor
struct DeviceProvisioningClientTests {
    private let token = String(repeating: "ab", count: 32)
    private let challenge = "00112233445566778899aabbccddeeff"

    private var payload: QrPayload {
        QrPayload(productId: "smart-water", sn: "WATER-0001", token: token)
    }

    private func makeClient(
        wifiScanTimeout: TimeInterval = 0.4,
        responseTimeout: TimeInterval = 0.4
    ) -> (DeviceProvisioningClient, FakeBLETransport) {
        let fake = FakeBLETransport(payload: payload, challenge: challenge)
        let client = DeviceProvisioningClient(
            transport: fake,
            scanDuration: 0.01,
            connectTimeout: 0.3,
            readTimeout: 0.3,
            responseTimeout: responseTimeout,
            wifiScanTimeout: wifiScanTimeout,
            writeTimeout: 0.3
        )
        return (client, fake)
    }

    private func expectError(
        _ code: PairingErrorCode,
        _ operation: () async throws -> Void
    ) async {
        do {
            try await operation()
            Issue.record("Expected PairingError.\(code.rawValue)")
        } catch let error as PairingError {
            #expect(error.code == code)
        } catch {
            Issue.record("Unexpected error: \(error)")
        }
    }

    @Test("Connect validates INFO against the QR payload and returns RSSI")
    func connectValidatesIdentity() async throws {
        let (client, fake) = makeClient()
        let rssi = try await client.connect(to: payload)

        #expect(rssi == -48)
        #expect(fake.scanCalls == 1)
        #expect(fake.connectCalls == 1)
        #expect(client.isConnected)
        #expect(fake.writes.isEmpty)
    }

    @Test("Connection and provisioning report each observable phase once")
    func progressCallbacks() async throws {
        let (client, fake) = makeClient()
        var connectSteps: [Int] = []
        _ = try await client.connect(to: payload) { connectSteps.append($0) }
        #expect(connectSteps == [0, 1, 2])

        var provisionSteps: [Int] = []
        fake.provisionReplies = [.success(ip: "192.0.2.19")]
        _ = try await client.provision(
            ssid: "Home",
            password: "12345678"
        ) { provisionSteps.append($0) }
        #expect(provisionSteps == [0, 1, 2])
    }

    @Test("An unsupported Bluetooth central is distinct from denied permission")
    func unsupportedBluetoothMapping() async throws {
        let (client, fake) = makeClient()
        fake.initializeError = .unsupported
        await expectError(.unsupported) {
            _ = try await client.connect(to: payload)
        }
        #expect(fake.connectCalls == 0)
    }

    @Test("Connect rejects an INFO identity that differs from the QR payload")
    func connectRejectsWrongIdentity() async throws {
        let (client, fake) = makeClient()
        let wrong = try JSONSerialization.data(withJSONObject: [
            "v": 1,
            "sn": "WATER-OTHER",
            "productId": payload.productId,
            "challenge": challenge,
        ])
        fake.infoOverride = wrong

        await expectError(.identity) {
            _ = try await client.connect(to: payload)
        }
        #expect(fake.disconnectCalls == 1)
        #expect(!client.isConnected)
    }

    @Test("Connect rejects an invalid challenge without registering a session")
    func connectRejectsInvalidChallenge() async throws {
        let (client, fake) = makeClient()
        fake.infoOverride = try JSONSerialization.data(withJSONObject: [
            "v": 1,
            "sn": payload.sn,
            "productId": payload.productId,
            "challenge": "not-a-challenge",
        ])

        await expectError(.identity) {
            _ = try await client.connect(to: payload)
        }
        #expect(!client.isConnected)
    }

    @Test("Discovery only accepts one device advertising the scanned serial")
    func discoveryMustBeUnique() async throws {
        let (client, fake) = makeClient()
        fake.scanAdvertisements = []
        await expectError(.discovery) {
            _ = try await client.connect(to: payload)
        }
        #expect(fake.connectCalls == 0)

        let (client2, fake2) = makeClient()
        fake2.scanAdvertisements = [
            BLEAdvertisement(deviceID: "a", localName: "SF-\(payload.sn)", rssi: -40),
            BLEAdvertisement(deviceID: "b", localName: "sf-\(payload.sn)", rssi: -50),
        ]
        await expectError(.discovery) {
            _ = try await client2.connect(to: payload)
        }
        #expect(fake2.connectCalls == 0)
    }

    @Test("WiFi scan filters, deduplicates, sorts and cancels its notification")
    func wifiScanParsesNetworks() async throws {
        let (client, fake) = makeClient()
        _ = try await client.connect(to: payload)
        fake.wifiScanNetworks = [
            ["ssid": "Home", "rssi": -60, "secure": true],
            ["ssid": "Home", "rssi": -45, "secure": true],
            ["ssid": "Guest", "rssi": -80, "secure": false],
            ["ssid": "", "rssi": -50, "secure": true],
            ["ssid": String(repeating: "x", count: 40), "rssi": -50, "secure": true],
            ["rssi": -50],
            "not-an-object",
        ]

        let result = try await client.scanWifi()

        #expect(result.error == nil)
        #expect(result.networks == [
            WifiNetwork(ssid: "Home", rssi: -45, secure: true),
            WifiNetwork(ssid: "Guest", rssi: -80, secure: false),
        ])
        #expect(fake.controlRequests.count == 1)
        #expect(Set(fake.controlRequests[0].keys) == ["requestId", "action"])
        #expect(fake.controlRequests[0]["action"] as? String == "wifiScan")
        #expect(fake.stopNotificationCalls == 1)
        #expect(client.isConnected)
    }

    @Test("WiFi scan surfaces a device refusal and a bounded timeout")
    func wifiScanErrors() async throws {
        let (client, fake) = makeClient()
        _ = try await client.connect(to: payload)
        fake.wifiScanError = "设备正在供水或排水，请稍后再试"
        let refused = try await client.scanWifi()
        #expect(refused.networks.isEmpty)
        #expect(refused.error == "设备正在供水或排水，请稍后再试")

        let (timeoutClient, timeoutFake) = makeClient(wifiScanTimeout: 0.05)
        _ = try await timeoutClient.connect(to: payload)
        timeoutFake.wifiScanSilent = true
        let timedOut = try await timeoutClient.scanWifi()
        #expect(timedOut.networks.isEmpty)
        #expect(timedOut.error?.contains("搜索超时") == true)
        #expect(timeoutFake.stopNotificationCalls == 1)
    }

    @Test("Provision encrypts credentials, verifies the receipt and closes the session")
    func provisionSuccess() async throws {
        let (client, fake) = makeClient()
        _ = try await client.connect(to: payload)
        fake.provisionReplies = [.success(ip: "192.0.2.19")]

        let result = try await client.provision(ssid: "Home 2.4G", password: "12345678")

        #expect(result.ip == "192.0.2.19")
        #expect(result.ssid == "Home 2.4G")
        #expect(fake.provisionRequests.count == 1)
        #expect(fake.provisionRequests[0].ssid == "Home 2.4G")
        #expect(fake.provisionRequests[0].password == "12345678")
        #expect(fake.stopNotificationCalls == 1)
        #expect(fake.disconnectCalls == 1)
        #expect(!client.isConnected)
        #expect(fake.writes.contains { $0.characteristic == DeviceUUID.config })
    }

    @Test("Firmware failure receipts map to profile and network errors")
    func provisionFailureMapping() async throws {
        let (client, fake) = makeClient()
        _ = try await client.connect(to: payload)
        fake.provisionReplies = [.failure(error: "PROFILE_SAVE_FAILED")]
        await expectError(.profile) {
            _ = try await client.provision(ssid: "Home", password: "12345678")
        }
        #expect(fake.disconnectCalls == 1)

        let (client2, fake2) = makeClient()
        _ = try await client2.connect(to: payload)
        fake2.provisionReplies = [.failure(error: "JOIN_FAILED")]
        await expectError(.network) {
            _ = try await client2.provision(ssid: "Home", password: "12345678")
        }
        #expect(fake2.disconnectCalls == 1)
    }

    @Test("A mismatched receipt is rejected")
    func provisionRejectsMismatchedReceipt() async throws {
        let (client, fake) = makeClient()
        _ = try await client.connect(to: payload)
        fake.provisionReplies = [.wrongRequestID]
        await expectError(.invalid) {
            _ = try await client.provision(ssid: "Home", password: "12345678")
        }

        let (client2, fake2) = makeClient()
        _ = try await client2.connect(to: payload)
        fake2.provisionReplies = [.invalidIP("0.0.0.0")]
        await expectError(.invalid) {
            _ = try await client2.provision(ssid: "Home", password: "12345678")
        }
    }

    @Test("Invalid WiFi input is rejected before any credentials are sent")
    func provisionValidatesInput() async throws {
        let (client, fake) = makeClient()
        _ = try await client.connect(to: payload)
        await expectError(.invalidInput) {
            _ = try await client.provision(ssid: "Home", password: "short")
        }
        #expect(fake.provisionRequests.isEmpty)
        #expect(fake.writes.isEmpty)
        #expect(client.isConnected)
    }

    @Test("Provision timeout ends the wait and closes the session")
    func provisionTimeout() async throws {
        let (client, fake) = makeClient(responseTimeout: 0.05)
        _ = try await client.connect(to: payload)
        fake.provisionReplies = [.silence]
        await expectError(.timeout) {
            _ = try await client.provision(ssid: "Home", password: "12345678")
        }
        #expect(fake.stopNotificationCalls == 1)
        #expect(fake.disconnectCalls == 1)
        #expect(!client.isConnected)
    }
}
