import DeviceLink
import Foundation
import SilifieldCore
import Testing

@Suite("Provisioning flow model")
@MainActor
struct ProvisioningFlowModelTests {
    private let token = String(repeating: "ab", count: 32)
    private let challenge = "00112233445566778899aabbccddeeff"

    private var payload: QrPayload {
        QrPayload(productId: "smart-water", sn: "WATER-0001", token: token)
    }

    private func make(
        wifiScanTimeout: TimeInterval = 0.4,
        responseTimeout: TimeInterval = 0.4,
        previousSSID: String? = nil,
        wasBoundBefore: Bool = false,
        onBound: @escaping @MainActor (ProvisionResult, Int) -> Void = { _, _ in }
    ) -> (ProvisioningFlowModel, FakeBLETransport) {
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
        let model = ProvisioningFlowModel(
            payload: payload,
            previousSSID: previousSSID,
            wasBoundBefore: wasBoundBefore,
            client: client,
            onBound: onBound
        )
        return (model, fake)
    }

    private func waitUntil(
        timeout: TimeInterval = 1.5,
        _ condition: @MainActor () -> Bool
    ) async -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if condition() { return true }
            try? await Task.sleep(for: .milliseconds(5))
        }
        return condition()
    }

    @Test("Start connects, auto-selects a WiFi network and succeeds")
    func successfulFlow() async throws {
        var bound: [(ProvisionResult, Int)] = []
        let (model, fake) = make(
            onBound: { result, rssi in bound.append((result, rssi)) }
        )
        fake.wifiScanNetworks = [
            ["ssid": "Guest", "rssi": -80, "secure": false],
            ["ssid": "Home", "rssi": -55, "secure": true],
        ]
        fake.provisionReplies = [.success(ip: "192.0.2.19")]

        model.start()
        #expect(await waitUntil { model.phase == .wifi && !model.isScanningWifi })
        #expect(model.ssid == "Home")
        #expect(model.rssi == -48)
        #expect(model.networks.count == 2)

        model.password = "12345678"
        model.submit()
        #expect(await waitUntil { model.phase == .success })
        #expect(model.result?.ip == "192.0.2.19")
        #expect(model.result?.ssid == "Home")
        #expect(model.password.isEmpty)
        #expect(bound.count == 1)
        #expect(bound.first?.0.ip == "192.0.2.19")
        #expect(bound.first?.1 == -48)
        #expect(fake.provisionRequests.count == 1)
        model.stop()
    }

    @Test("The previous network is preferred when the device sees it")
    func previousNetworkSuggestion() async throws {
        let (model, fake) = make(previousSSID: "Home")
        fake.wifiScanNetworks = [
            ["ssid": "Guest", "rssi": -40, "secure": true],
            ["ssid": "Home", "rssi": -70, "secure": true],
        ]
        model.start()
        #expect(await waitUntil { model.phase == .wifi && !model.isScanningWifi })
        #expect(model.ssid == "Home")
        model.stop()
    }

    @Test("Invalid credentials stay on the form without sending a config")
    func validationFailure() async throws {
        let (model, fake) = make()
        model.start()
        #expect(await waitUntil { model.phase == .wifi && !model.isScanningWifi })
        model.ssid = "Home"
        model.password = "short"
        model.submit()

        #expect(model.credentialIssue == "WiFi 密码应为 8–63 字节")
        #expect(model.phase == .wifi)
        #expect(fake.provisionRequests.isEmpty)
        model.stop()
    }

    @Test("A failed connection can be retried after Bluetooth becomes available")
    func connectionRetry() async throws {
        let (model, fake) = make()
        fake.enabled = false
        model.start()
        #expect(await waitUntil { model.phase == .failed })
        #expect(model.error?.code == .disabled)

        fake.enabled = true
        fake.wifiScanNetworks = [
            ["ssid": "Home", "rssi": -55, "secure": true],
        ]
        model.retryConnection()
        #expect(await waitUntil { model.phase == .wifi && !model.isScanningWifi })
        #expect(model.error == nil)
        #expect(model.ssid == "Home")
        model.stop()
    }

    @Test("A failed WiFi join returns to a fresh form and a retry can succeed")
    func provisioningRetry() async throws {
        var boundCount = 0
        let (model, fake) = make(onBound: { _, _ in boundCount += 1 })
        fake.wifiScanNetworks = [
            ["ssid": "Home", "rssi": -55, "secure": true],
        ]
        fake.provisionReplies = [
            .failure(error: "JOIN_FAILED"),
            .success(ip: "192.0.2.19"),
        ]

        model.start()
        #expect(await waitUntil { model.phase == .wifi && !model.isScanningWifi })
        model.password = "12345678"
        model.submit()
        #expect(await waitUntil { model.phase == .failed })
        #expect(model.error?.code == .network)
        #expect(boundCount == 0)
        #expect(model.password.isEmpty)
        #expect(model.ssid == "Home")

        model.retryConnection()
        #expect(await waitUntil { model.phase == .wifi && !model.isScanningWifi })
        model.password = "12345678"
        model.submit()
        #expect(await waitUntil { model.phase == .success })
        #expect(boundCount == 1)
        model.stop()
    }

    @Test("A WiFi scan timeout still allows manual credentials")
    func scanTimeoutAllowsManualInput() async throws {
        let (model, fake) = make(wifiScanTimeout: 0.05)
        fake.wifiScanSilent = true
        fake.provisionReplies = [.success(ip: "192.0.2.19")]
        model.start()
        #expect(await waitUntil { model.phase == .wifi && !model.isScanningWifi })
        #expect(model.scanNote?.contains("搜索超时") == true)
        #expect(model.networks.isEmpty)

        model.ssid = "Hidden WiFi"
        model.password = "12345678"
        model.submit()
        #expect(await waitUntil { model.phase == .success })
        #expect(model.result?.ssid == "Hidden WiFi")
        model.stop()
    }

    @Test("Rescanning a network clears the previous password")
    func rescanClearsPassword() async throws {
        let (model, fake) = make()
        model.start()
        #expect(await waitUntil { model.phase == .wifi && !model.isScanningWifi })
        model.password = "12345678"
        model.rescanWifi()
        #expect(model.password.isEmpty)
        #expect(await waitUntil { !model.isScanningWifi })
        model.stop()
        _ = fake
    }
}
