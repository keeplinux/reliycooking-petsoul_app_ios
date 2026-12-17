import Combine
import Foundation
import SilifieldCore

/// Presentation state for the native provisioning flow. It owns the BLE work
/// tasks so a disappearing screen can cancel connection, WiFi scan and
/// provisioning instead of leaving an open device session behind.
@MainActor
public final class ProvisioningFlowModel: ObservableObject {
    public enum Phase: Equatable, Sendable {
        case idle
        case connecting
        case wifi
        case provisioning
        case success
        case failed
    }

    public let payload: QrPayload
    public let previousSSID: String?
    public let wasBoundBefore: Bool

    @Published public private(set) var phase: Phase = .idle
    @Published public private(set) var connectStep = 0
    @Published public private(set) var provisionStep = 0
    @Published public private(set) var rssi = 0
    @Published public private(set) var networks: [WifiNetwork] = []
    @Published public private(set) var isScanningWifi = false
    @Published public private(set) var scanNote: String?
    @Published public private(set) var error: PairingError?
    @Published public private(set) var result: ProvisionResult?
    @Published public private(set) var credentialIssue: String?
    @Published public var ssid = ""
    @Published public var password = ""
    @Published public var showPassword = false

    private let client: DeviceProvisioningClient
    private let onBound: @MainActor (ProvisionResult, Int) -> Void
    private var connectionTask: Task<Void, Never>?
    private var wifiScanTask: Task<Void, Never>?
    private var provisionTask: Task<Void, Never>?
    private var started = false
    private var stopped = false

    public init(
        payload: QrPayload,
        previousSSID: String?,
        wasBoundBefore: Bool,
        client: DeviceProvisioningClient,
        onBound: @escaping @MainActor (ProvisionResult, Int) -> Void
    ) {
        self.payload = payload
        self.previousSSID = previousSSID
        self.wasBoundBefore = wasBoundBefore
        self.client = client
        self.onBound = onBound
    }

    public var canSubmit: Bool {
        phase == .wifi
            && !isScanningWifi
            && !ssid.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    public var isFiveGHzHint: Bool {
        WifiRules.isFiveGHzHint(ssid)
    }

    public func start() {
        guard !started, !stopped else { return }
        started = true
        beginConnection()
    }

    public func retryConnection() {
        guard phase == .failed, !stopped else { return }
        beginConnection()
    }

    public func rescanWifi() {
        guard phase == .wifi, !isScanningWifi, !stopped else { return }
        password = ""
        credentialIssue = nil
        beginWifiScan()
    }

    public func selectNetwork(_ network: WifiNetwork) {
        guard phase == .wifi, !isScanningWifi else { return }
        ssid = network.ssid
        credentialIssue = nil
    }

    public func submit() {
        guard canSubmit, !stopped else { return }
        if let issue = WifiRules.issue(ssid: ssid, password: password) {
            credentialIssue = issue
            return
        }
        credentialIssue = nil
        let attemptSSID = ssid
        let attemptPassword = password
        phase = .provisioning
        provisionStep = 0
        error = nil
        result = nil

        provisionTask = Task { [weak self] in
            await self?.runProvision(ssid: attemptSSID, password: attemptPassword)
        }
    }

    public func stop() {
        guard !stopped else { return }
        stopped = true
        connectionTask?.cancel()
        wifiScanTask?.cancel()
        provisionTask?.cancel()
        connectionTask = nil
        wifiScanTask = nil
        provisionTask = nil
        isScanningWifi = false
        let client = self.client
        Task {
            await client.disconnect()
        }
    }

    private func beginConnection() {
        connectionTask?.cancel()
        wifiScanTask?.cancel()
        provisionTask?.cancel()
        phase = .connecting
        connectStep = 0
        provisionStep = 0
        rssi = 0
        networks = []
        scanNote = nil
        isScanningWifi = false
        error = nil
        result = nil
        credentialIssue = nil
        password = ""

        connectionTask = Task { [weak self] in
            await self?.runConnection()
        }
    }

    private func runConnection() async {
        defer { connectionTask = nil }
        do {
            let rssi = try await client.connect(to: payload) { [weak self] step in
                guard let self, !Task.isCancelled else { return }
                self.connectStep = step
            }
            guard !Task.isCancelled else { return }
            self.rssi = rssi
            phase = .wifi
            beginWifiScan()
        } catch {
            guard !Task.isCancelled else { return }
            fail(error as? PairingError ?? PairingError(.connection))
        }
    }

    private func beginWifiScan() {
        guard phase == .wifi, !isScanningWifi, !stopped else { return }
        isScanningWifi = true
        scanNote = nil
        networks = []
        wifiScanTask = Task { [weak self] in
            await self?.runWifiScan()
        }
    }

    private func runWifiScan() async {
        defer { wifiScanTask = nil }
        do {
            let scan = try await client.scanWifi()
            guard !Task.isCancelled else { return }
            isScanningWifi = false
            networks = scan.networks
            scanNote = scan.error
            if ssid.isEmpty {
                suggestNetwork(scan.networks)
            }
        } catch {
            guard !Task.isCancelled else { return }
            isScanningWifi = false
            networks = []
            if let error = error as? PairingError, error.code == .disconnected {
                fail(error)
            } else {
                scanNote = "搜索失败，可手动输入 WiFi 名称"
            }
        }
    }

    private func runProvision(ssid: String, password: String) async {
        defer { provisionTask = nil }
        do {
            let result = try await client.provision(
                ssid: ssid,
                password: password
            ) { [weak self] step in
                guard let self, !Task.isCancelled else { return }
                self.provisionStep = step
            }
            guard !Task.isCancelled else { return }
            self.result = result
            onBound(result, rssi)
            provisionStep = 2
            self.password = ""
            phase = .success
        } catch {
            guard !Task.isCancelled else { return }
            fail(error as? PairingError ?? PairingError(.send))
        }
    }

    private func fail(_ error: PairingError) {
        self.error = error
        isScanningWifi = false
        password = ""
        phase = .failed
    }

    private func suggestNetwork(_ networks: [WifiNetwork]) {
        let secure = networks.filter {
            $0.secure && !$0.ssid.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
        if let previousSSID,
           let previous = secure.first(where: { $0.ssid == previousSSID })
        {
            ssid = previous.ssid
        } else if let first = secure.first {
            ssid = first.ssid
        }
    }
}
