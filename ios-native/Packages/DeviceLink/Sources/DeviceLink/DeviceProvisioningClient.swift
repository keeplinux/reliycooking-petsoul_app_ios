import DeviceProtocol
import Foundation
import SilifieldCore

/// Port of the existing Web hardware client for the small BLE provisioning
/// exchange used by the water station.
///
/// A connection is deliberately bound to the scanned QR identity. The engine
/// checks the device's INFO response against that identity before accepting a
/// challenge, and every following request is authenticated with AES-GCM using
/// the QR token and the fresh per-connection challenge.
@MainActor
public final class DeviceProvisioningClient {
    private struct Session: Sendable {
        let deviceID: String
        let payload: QrPayload
        let challenge: String
    }

    private struct DeviceInfo: Decodable {
        let v: Int
        let sn: String
        let productId: String
        let challenge: String
    }

    private struct ProvisionRequest: Encodable {
        let requestId: String
        let ssid: String
        let password: String
    }

    private struct ControlRequest: Encodable {
        let requestId: String
        let action: String
    }

    private struct ProvisionReply: Decodable {
        let requestId: String?
        let ssid: String?
        let status: String?
        let ip: String?
        let error: String?
    }

    private let transport: any BLETransport
    private let scanDuration: TimeInterval
    private let connectTimeout: TimeInterval
    private let readTimeout: TimeInterval
    private let responseTimeout: TimeInterval
    private let wifiScanTimeout: TimeInterval
    private let writeTimeout: TimeInterval
    private var session: Session?

    public init(
        transport: any BLETransport,
        scanDuration: TimeInterval = 4,
        connectTimeout: TimeInterval = 15,
        readTimeout: TimeInterval = 8,
        responseTimeout: TimeInterval = 45,
        wifiScanTimeout: TimeInterval = 30,
        writeTimeout: TimeInterval = 8
    ) {
        self.transport = transport
        self.scanDuration = scanDuration
        self.connectTimeout = connectTimeout
        self.readTimeout = readTimeout
        self.responseTimeout = responseTimeout
        self.wifiScanTimeout = wifiScanTimeout
        self.writeTimeout = writeTimeout
    }

    public var isConnected: Bool { session != nil }

    /// Auto-discovers exactly one device advertising `SF-<serial>`, verifies its
    /// INFO response and returns the observed RSSI. No system picker is used:
    /// if there is not one unambiguous match the caller gets a discovery error.
    public func connect(
        to payload: QrPayload,
        onStep: (@MainActor (Int) -> Void)? = nil
    ) async throws -> Int {
        await disconnect()
        guard DeviceHex.isValidKey(payload.token) else {
            throw PairingError(.identity)
        }

        let transport = self.transport
        var stage: PairingErrorCode = .permission
        var attemptedDeviceID: String?
        do {
            try await transport.initialize()
            guard await transport.isEnabled() else {
                throw PairingError(.disabled)
            }

            stage = .discovery
            onStep?(0)
            let duration = scanDuration
            let advertisements = try await withTimeout(
                seconds: duration + 2,
                timeout: .discovery
            ) {
                try await transport.scan(
                    serviceUUIDs: [DeviceUUID.service],
                    duration: duration
                )
            }
            let wantedName = "sf-\(payload.sn)".lowercased()
            let matching = advertisements.filter {
                ($0.localName ?? "").lowercased() == wantedName
            }
            let deviceIDs = Set(matching.map(\.deviceID))
            guard deviceIDs.count == 1, let deviceID = deviceIDs.first else {
                throw PairingError(.discovery)
            }
            let advertisedRSSI = matching.first?.rssi ?? 0
            attemptedDeviceID = deviceID

            stage = .connection
            onStep?(1)
            try await transport.connect(
                deviceID: deviceID,
                serviceUUIDs: [DeviceUUID.service],
                timeout: connectTimeout
            )

            stage = .identity
            onStep?(2)
            let rawInfo = try await withTimeout(seconds: readTimeout, timeout: .connection) {
                try await transport.read(
                    deviceID: deviceID,
                    serviceUUID: DeviceUUID.service,
                    characteristic: DeviceUUID.info
                )
            }
            let info: DeviceInfo
            do {
                info = try JSONDecoder().decode(DeviceInfo.self, from: rawInfo)
            } catch {
                throw PairingError(.identity)
            }
            guard info.v == 1,
                  info.sn == payload.sn,
                  info.productId == payload.productId,
                  Self.isValidChallenge(info.challenge)
            else {
                throw PairingError(.identity)
            }

            let rssi = (try? await withTimeout(seconds: 3, timeout: .connection) {
                try await transport.readRSSI(deviceID: deviceID)
            }) ?? advertisedRSSI
            session = Session(deviceID: deviceID, payload: payload, challenge: info.challenge)
            return rssi
        } catch {
            if let attemptedDeviceID {
                await transport.disconnect(deviceID: attemptedDeviceID)
            }
            throw mapped(error, stage: stage)
        }
    }

    /// Asks the connected device for nearby 2.4GHz networks. Wi-Fi scan failures
    /// are returned as a fallback message instead of disconnecting the session.
    public func scanWifi() async throws -> WifiScanResult {
        guard let current = session else {
            throw PairingError(.disconnected)
        }
        let transport = self.transport
        let deviceID = current.deviceID
        let aad = "\(current.payload.sn):\(current.challenge)"
        let requestId = UUID().uuidString.lowercased()
        let requestData: Data
        let envelope: String
        do {
            requestData = try JSONEncoder().encode(
                ControlRequest(requestId: requestId, action: "wifiScan")
            )
            envelope = try DeviceCipher.seal(
                keyHex: current.payload.token,
                aad: aad + ":control",
                plaintext: requestData
            )
        } catch {
            throw PairingError(.invalid)
        }

        let stream: AsyncThrowingStream<Data, Error>
        do {
            stream = try await transport.notifications(
                deviceID: deviceID,
                serviceUUID: DeviceUUID.service,
                characteristic: DeviceUUID.state
            )
        } catch {
            throw mapped(error, stage: .send)
        }

        do {
            try await send(
                envelope: envelope,
                deviceID: deviceID,
                characteristic: DeviceUUID.control
            )
            let result = try await waitForResponse(
                stream: stream,
                timeout: wifiScanTimeout
            ) { raw in
                Self.parseWifiScan(
                    raw: raw,
                    token: current.payload.token,
                    aad: aad + ":state",
                    requestId: requestId
                )
            }
            await transport.stopNotifications(
                deviceID: deviceID,
                serviceUUID: DeviceUUID.service,
                characteristic: DeviceUUID.state
            )
            return result
        } catch let error as PairingError where error.code == .timeout {
            await transport.stopNotifications(
                deviceID: deviceID,
                serviceUUID: DeviceUUID.service,
                characteristic: DeviceUUID.state
            )
            return WifiScanResult(
                networks: [],
                error: "搜索超时，可重试或手动输入 WiFi 名称"
            )
        } catch {
            await transport.stopNotifications(
                deviceID: deviceID,
                serviceUUID: DeviceUUID.service,
                characteristic: DeviceUUID.state
            )
            let mappedError = mapped(error, stage: .send)
            if mappedError.code == .disconnected, session?.deviceID == deviceID {
                session = nil
            }
            throw mappedError
        }
    }

    /// Encrypts the WiFi credentials with the QR token and fresh challenge,
    /// sends them over the CONFIG characteristic and validates the encrypted
    /// receipt from STATUS. The session closes on every result, matching the
    /// existing client: a successful device must be reached over LAN afterwards.
    public func provision(
        ssid: String,
        password: String,
        onStep: (@MainActor (Int) -> Void)? = nil
    ) async throws -> ProvisionResult {
        guard let current = session else {
            throw PairingError(.disconnected)
        }
        if let issue = WifiRules.issue(ssid: ssid, password: password) {
            throw PairingError(.invalidInput, message: issue)
        }

        let transport = self.transport
        let deviceID = current.deviceID
        let aad = "\(current.payload.sn):\(current.challenge)"
        let requestId = UUID().uuidString.lowercased()
        let request = ProvisionRequest(requestId: requestId, ssid: ssid, password: password)
        let envelope: String
        do {
            envelope = try DeviceCipher.seal(
                keyHex: current.payload.token,
                aad: aad + ":request",
                plaintext: try JSONEncoder().encode(request)
            )
        } catch {
            await finishSession(deviceID: deviceID)
            throw PairingError(.invalid)
        }

        let stream: AsyncThrowingStream<Data, Error>
        do {
            stream = try await transport.notifications(
                deviceID: deviceID,
                serviceUUID: DeviceUUID.service,
                characteristic: DeviceUUID.status
            )
        } catch {
            await finishSession(deviceID: deviceID)
            throw mapped(error, stage: .send)
        }

        do {
            onStep?(0)
            try await send(
                envelope: envelope,
                deviceID: deviceID,
                characteristic: DeviceUUID.config
            )
            onStep?(1)
            let result = try await waitForResponse(
                stream: stream,
                timeout: responseTimeout
            ) { raw in
                guard
                    let plain = try? DeviceCipher.open(
                        keyHex: current.payload.token,
                        aad: aad + ":response",
                        rawEnvelope: raw
                    )
                else {
                    throw PairingError(.invalid)
                }
                let reply: ProvisionReply
                do {
                    reply = try JSONDecoder().decode(ProvisionReply.self, from: plain)
                } catch {
                    throw PairingError(.invalid)
                }
                guard reply.requestId == requestId, reply.ssid == ssid else {
                    throw PairingError(.invalid)
                }
                if reply.status == "failed" {
                    throw PairingError(
                        reply.error == "PROFILE_SAVE_FAILED" ? .profile : .network
                    )
                }
                guard reply.status == "connected",
                      let ip = reply.ip,
                      Self.isValidIP(ip)
                else {
                    throw PairingError(.invalid)
                }
                return ProvisionResult(ip: ip, ssid: ssid, boundAt: Date())
            }
            await finishSession(deviceID: deviceID)
            onStep?(2)
            return result
        } catch {
            await finishSession(deviceID: deviceID)
            throw mapped(error, stage: .send)
        }
    }

    public func disconnect() async {
        guard let deviceID = session?.deviceID else { return }
        await finishSession(deviceID: deviceID)
    }

    private func finishSession(deviceID: String) async {
        await transport.stopNotifications(
            deviceID: deviceID,
            serviceUUID: DeviceUUID.service,
            characteristic: DeviceUUID.status
        )
        await transport.disconnect(deviceID: deviceID)
        if session?.deviceID == deviceID {
            session = nil
        }
    }

    private func send(envelope: String, deviceID: String, characteristic: String) async throws {
        let transport = self.transport
        let packets: [Data]
        do {
            packets = try DeviceFrameCodec.frames(for: envelope)
        } catch {
            throw PairingError(.invalid)
        }
        let timeout = writeTimeout
        for packet in packets {
            try await withTimeout(seconds: timeout, timeout: .send) {
                try await transport.write(
                    deviceID: deviceID,
                    serviceUUID: DeviceUUID.service,
                    characteristic: characteristic,
                    data: packet
                )
            }
        }
    }

    private func withTimeout<T: Sendable>(
        seconds: TimeInterval,
        timeout: PairingErrorCode,
        _ operation: @escaping @Sendable () async throws -> T
    ) async throws -> T {
        let transportError = PairingError(timeout)
        return try await withThrowingTaskGroup(of: T.self) { group in
            group.addTask { try await operation() }
            group.addTask {
                try await Task.sleep(for: .seconds(seconds))
                throw transportError
            }
            defer { group.cancelAll() }
            guard let result = try await group.next() else {
                throw transportError
            }
            return result
        }
    }

    private func waitForResponse<T: Sendable>(
        stream: AsyncThrowingStream<Data, Error>,
        timeout: TimeInterval,
        parse: @escaping @Sendable (String) throws -> T?
    ) async throws -> T {
        let timeoutError = PairingError(.timeout)
        return try await withThrowingTaskGroup(of: T.self) { group in
            group.addTask {
                var reader = DeviceFrameReader()
                for try await packet in stream {
                    try Task.checkCancellation()
                    guard let raw = try? reader.push(packet) else {
                        continue
                    }
                    if let result = try parse(raw) {
                        return result
                    }
                }
                throw PairingError(.disconnected)
            }
            group.addTask {
                try await Task.sleep(for: .seconds(timeout))
                throw timeoutError
            }
            defer { group.cancelAll() }
            guard let result = try await group.next() else {
                throw timeoutError
            }
            return result
        }
    }

    private func mapped(_ error: Error, stage: PairingErrorCode) -> PairingError {
        if let error = error as? PairingError {
            return error
        }
        if error is CancellationError {
            return PairingError(.cancelled)
        }
        if let error = error as? BLETransportError {
            switch error {
            case .unsupported:
                return PairingError(.unsupported)
            case .unauthorized:
                return PairingError(.permission)
            case .poweredOff:
                return PairingError(.disabled)
            case .disconnected:
                return PairingError(.disconnected)
            default:
                return PairingError(stage)
            }
        }
        return PairingError(stage)
    }

    private nonisolated static func isValidChallenge(_ value: String) -> Bool {
        guard value.utf8.count == 32,
              let bytes = try? DeviceHex.decode(value),
              bytes.count == 16
        else {
            return false
        }
        return true
    }

    private nonisolated static func parseWifiScan(
        raw: String,
        token: String,
        aad: String,
        requestId: String
    ) -> WifiScanResult? {
        guard let plain = try? DeviceCipher.open(
            keyHex: token,
            aad: aad,
            rawEnvelope: raw
        ),
            let root = try? JSONSerialization.jsonObject(with: plain) as? [String: Any],
            let scan = root["scan"] as? [String: Any],
            scan["requestId"] as? String == requestId
        else {
            return nil
        }
        if let error = scan["error"] as? String, !error.isEmpty {
            return WifiScanResult(networks: [], error: error)
        }
        return WifiScanResult(networks: parseNetworks(scan["networks"]), error: nil)
    }

    private nonisolated static func parseNetworks(_ value: Any?) -> [WifiNetwork] {
        guard let items = value as? [Any] else { return [] }
        var best: [String: WifiNetwork] = [:]
        for case let item as [String: Any] in items {
            guard
                let ssid = item["ssid"] as? String,
                !ssid.isEmpty,
                !ssid.utf8.contains(0),
                ssid.utf8.count <= 32,
                let number = item["rssi"] as? NSNumber,
                number.doubleValue.isFinite
            else {
                continue
            }
            let rounded = number.doubleValue.rounded()
            guard rounded >= -10_000, rounded <= 10_000 else { continue }
            let secure = (item["secure"] as? Bool) ?? false
            let network = WifiNetwork(ssid: ssid, rssi: Int(rounded), secure: secure)
            if let previous = best[ssid], previous.rssi > network.rssi {
                continue
            }
            best[ssid] = network
        }
        return best.values
            .sorted { lhs, rhs in
                if lhs.rssi == rhs.rssi { return lhs.ssid < rhs.ssid }
                return lhs.rssi > rhs.rssi
            }
            .prefix(20)
            .map { $0 }
    }

    private nonisolated static func isValidIP(_ value: String) -> Bool {
        guard value != "0.0.0.0", value != "255.255.255.255" else { return false }
        let parts = value.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 4 else { return false }
        for part in parts {
            guard !part.isEmpty,
                  part.allSatisfy({ $0 >= "0" && $0 <= "9" }),
                  let number = Int(part),
                  number <= 255
            else {
                return false
            }
        }
        return true
    }
}
