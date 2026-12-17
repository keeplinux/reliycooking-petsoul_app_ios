import DeviceLink
import DeviceProtocol
import Foundation
import SilifieldCore

@MainActor
final class FakeBLETransport: BLETransport {
    enum ProvisionReply {
        case success(ip: String)
        case failure(error: String)
        case wrongRequestID
        case invalidIP(String)
        case silence
    }

    struct ProvisionRequest: Equatable {
        let requestId: String
        let ssid: String
        let password: String
    }

    let payload: QrPayload
    let challenge: String
    let deviceID: String

    var scanAdvertisements: [BLEAdvertisement]?
    var enabled = true
    var initializeError: BLETransportError?
    var infoOverride: Data?
    var rssi = -48
    var provisionReplies: [ProvisionReply] = [.success(ip: "192.0.2.19")]
    var wifiScanNetworks: [Any] = []
    var wifiScanError: String?
    var wifiScanSilent = false

    private(set) var scanCalls = 0
    private(set) var connectCalls = 0
    private(set) var disconnectCalls = 0
    private(set) var stopNotificationCalls = 0
    private(set) var writes: [(characteristic: String, data: Data)] = []
    private(set) var provisionRequests: [ProvisionRequest] = []
    private(set) var controlRequests: [[String: Any]] = []

    private var connected = false
    private var configReader = DeviceFrameReader()
    private var controlReader = DeviceFrameReader()
    private var continuations: [String: AsyncThrowingStream<Data, Error>.Continuation] = [:]

    init(
        payload: QrPayload,
        challenge: String = "00112233445566778899aabbccddeeff",
        deviceID: String = "fake-water"
    ) {
        self.payload = payload
        self.challenge = challenge
        self.deviceID = deviceID
    }

    func initialize() async throws {
        if let initializeError { throw initializeError }
    }

    func isEnabled() async -> Bool { enabled }

    func scan(serviceUUIDs: [String], duration: TimeInterval) async throws -> [BLEAdvertisement] {
        scanCalls += 1
        if let scanAdvertisements { return scanAdvertisements }
        return [
            BLEAdvertisement(
                deviceID: deviceID,
                localName: "SF-\(payload.sn)",
                rssi: rssi
            ),
        ]
    }

    func connect(
        deviceID: String,
        serviceUUIDs: [String],
        timeout: TimeInterval
    ) async throws {
        connectCalls += 1
        guard deviceID == self.deviceID else {
            throw BLETransportError.notFound
        }
        connected = true
        configReader.reset()
        controlReader.reset()
        continuations.removeAll()
    }

    func disconnect(deviceID: String) async {
        disconnectCalls += 1
        connected = false
        for continuation in continuations.values {
            continuation.finish(throwing: BLETransportError.disconnected)
        }
        continuations.removeAll()
    }

    func read(
        deviceID: String,
        serviceUUID: String,
        characteristic: String
    ) async throws -> Data {
        guard connected else { throw BLETransportError.disconnected }
        guard characteristic == DeviceUUID.info else { throw BLETransportError.readFailed }
        if let infoOverride { return infoOverride }
        let info: [String: Any] = [
            "v": 1,
            "sn": payload.sn,
            "productId": payload.productId,
            "challenge": challenge,
        ]
        return try JSONSerialization.data(withJSONObject: info)
    }

    func readRSSI(deviceID: String) async throws -> Int {
        guard connected else { throw BLETransportError.disconnected }
        return rssi
    }

    func write(
        deviceID: String,
        serviceUUID: String,
        characteristic: String,
        data: Data
    ) async throws {
        guard connected else { throw BLETransportError.disconnected }
        writes.append((characteristic, data))
        if characteristic == DeviceUUID.config {
            if let raw = try configReader.push(data) {
                try handleProvision(raw)
            }
        } else if characteristic == DeviceUUID.control {
            if let raw = try controlReader.push(data) {
                try handleControl(raw)
            }
        } else {
            throw BLETransportError.writeFailed
        }
    }

    func notifications(
        deviceID: String,
        serviceUUID: String,
        characteristic: String
    ) async throws -> AsyncThrowingStream<Data, Error> {
        guard connected else { throw BLETransportError.disconnected }
        let stream = AsyncThrowingStream<Data, Error> { continuation in
            self.continuations[characteristic] = continuation
        }
        return stream
    }

    func stopNotifications(
        deviceID: String,
        serviceUUID: String,
        characteristic: String
    ) async {
        stopNotificationCalls += 1
        continuations.removeValue(forKey: characteristic)?.finish()
    }

    private func handleProvision(_ raw: String) throws {
        let body = try JSONObject(
            DeviceCipher.open(
                keyHex: payload.token,
                aad: "\(payload.sn):\(challenge):request",
                rawEnvelope: raw
            )
        )
        guard let requestId = body["requestId"] as? String,
              let ssid = body["ssid"] as? String,
              let password = body["password"] as? String
        else {
            throw BLETransportError.writeFailed
        }
        provisionRequests.append(
            ProvisionRequest(requestId: requestId, ssid: ssid, password: password)
        )

        let behavior = provisionReplies.isEmpty ? .silence : provisionReplies.removeFirst()
        var response: [String: Any] = ["ssid": ssid]
        switch behavior {
        case let .success(ip):
            response["requestId"] = requestId
            response["status"] = "connected"
            response["ip"] = ip
        case let .failure(error):
            response["requestId"] = requestId
            response["status"] = "failed"
            response["error"] = error
        case .wrongRequestID:
            response["requestId"] = "another-request"
            response["status"] = "connected"
            response["ip"] = "192.0.2.19"
        case let .invalidIP(ip):
            response["requestId"] = requestId
            response["status"] = "connected"
            response["ip"] = ip
        case .silence:
            return
        }
        let plain = try JSONSerialization.data(withJSONObject: response)
        let sealed = try DeviceCipher.seal(
            keyHex: payload.token,
            aad: "\(payload.sn):\(challenge):response",
            plaintext: plain
        )
        for frame in try DeviceFrameCodec.frames(for: sealed) {
            continuations[DeviceUUID.status]?.yield(frame)
        }
    }

    private func handleControl(_ raw: String) throws {
        let body = try JSONObject(
            DeviceCipher.open(
                keyHex: payload.token,
                aad: "\(payload.sn):\(challenge):control",
                rawEnvelope: raw
            )
        )
        controlRequests.append(body)
        guard !wifiScanSilent,
              let requestId = body["requestId"] as? String
        else {
            return
        }
        let scan: [String: Any]
        if let wifiScanError {
            scan = ["requestId": requestId, "error": wifiScanError]
        } else {
            scan = ["requestId": requestId, "networks": wifiScanNetworks]
        }
        let plain = try JSONSerialization.data(
            withJSONObject: ["v": 1, "scan": scan]
        )
        let sealed = try DeviceCipher.seal(
            keyHex: payload.token,
            aad: "\(payload.sn):\(challenge):state",
            plaintext: plain
        )
        for frame in try DeviceFrameCodec.frames(for: sealed) {
            continuations[DeviceUUID.state]?.yield(frame)
        }
    }

    private func JSONObject(_ data: Data) throws -> [String: Any] {
        guard let object = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        else {
            throw BLETransportError.writeFailed
        }
        return object
    }
}
