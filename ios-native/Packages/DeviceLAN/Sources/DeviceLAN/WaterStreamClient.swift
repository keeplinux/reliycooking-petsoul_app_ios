import CommonCrypto
import CryptoKit
import DeviceProtocol
import Foundation
import Network

public enum WaterStreamPreset: String, CaseIterable, Equatable, Sendable {
    case fhd   // 1920x1080 (207万像素, 16:9)
    case uxga  // 1600x1200 (192万像素, 4:3)
    case hd    // 1280x720  (92万像素, 16:9)

    public var label: String {
        switch self {
        case .fhd: "200W 1080P"
        case .uxga: "200W 4:3"
        case .hd: "720P 极速"
        }
    }

    public var quality: Int {
        switch self {
        case .fhd: 28
        case .uxga: 28
        case .hd: 18
        }
    }
}

public struct WaterStreamFrame: Equatable, Sendable {
    public let width: Int
    public let height: Int
    public let jpegData: Data
    public let sequence: UInt32
    public let fps: Double

    public init(
        width: Int,
        height: Int,
        jpegData: Data,
        sequence: UInt32,
        fps: Double
    ) {
        self.width = width
        self.height = height
        self.jpegData = jpegData
        self.sequence = sequence
        self.fps = fps
    }
}

public protocol WaterLANStreaming: AnyObject, Sendable {
    func startStream(
        credential: DeviceCredential,
        sn: String,
        preset: WaterStreamPreset
    ) -> AsyncThrowingStream<WaterStreamFrame, Error>
}

/// High-speed persistent authenticated TCP video stream client (port 42833).
/// Performs one challenge-response handshake, then continuously verifies and
/// decrypts hardware-accelerated AES-256-CTR + HMAC-SHA256 (proto v2) or
/// AES-256-GCM (proto v1) frames on a background queue for zero-lag 15 FPS playback.
public final class WaterStreamClient: WaterLANStreaming, @unchecked Sendable {
    public static let port: UInt16 = 42833
    private static let maxFrameBodyBytes = 400 * 1024

    private let port: UInt16
    private let requireWiFi: Bool
    private let hostOverride: String?

    public convenience init() {
        self.init(port: WaterStreamClient.port, requireWiFi: true)
    }

    public init(port: UInt16, requireWiFi: Bool = true) {
        self.port = port
        self.requireWiFi = requireWiFi
        self.hostOverride = nil
    }

    internal init(hostOverride: String, port: UInt16) {
        self.port = port
        self.requireWiFi = false
        self.hostOverride = hostOverride
    }

    public func startStream(
        credential: DeviceCredential,
        sn: String,
        preset: WaterStreamPreset = .fhd
    ) -> AsyncThrowingStream<WaterStreamFrame, Error> {
        AsyncThrowingStream(bufferingPolicy: .bufferingNewest(2)) { continuation in
            let hostText = self.hostOverride ?? credential.ip
            guard WaterLANWire.isValidSerial(sn),
                  let address = IPv4Address(hostText),
                  let endpointPort = NWEndpoint.Port(rawValue: self.port)
            else {
                continuation.finish(throwing: WaterLANError.unreachable)
                return
            }

            let session = StreamSession(
                host: address,
                port: endpointPort,
                requireWiFi: self.requireWiFi,
                credential: credential,
                sn: sn,
                preset: preset,
                continuation: continuation
            )
            continuation.onTermination = { _ in
                session.stop()
            }
            session.start()
        }
    }
}

private final class StreamSession: @unchecked Sendable {
    private enum Phase {
        case challenge
        case ack
        case frames
    }

    private let queue = DispatchQueue(
        label: "com.pawlink.silifield.water-stream",
        qos: .userInitiated
    )
    private let connection: NWConnection
    private let credential: DeviceCredential
    private let key: SymmetricKey
    private let sn: String
    private let preset: WaterStreamPreset
    private let continuation: AsyncThrowingStream<WaterStreamFrame, Error>.Continuation

    private var phase: Phase = .challenge
    private var protoVersion = 1
    private var encKeyBytes = Data()
    private var macKey = SymmetricKey(data: Data())
    private var buffer = Data()
    private var challenge = ""
    private var challengePrefix = Data()
    private var sequence: UInt32 = 0
    private var stopped = false
    private var watchdog: DispatchWorkItem?
    private var frameTimes: [CFAbsoluteTime] = []

    init(
        host: IPv4Address,
        port: NWEndpoint.Port,
        requireWiFi: Bool,
        credential: DeviceCredential,
        sn: String,
        preset: WaterStreamPreset,
        continuation: AsyncThrowingStream<WaterStreamFrame, Error>.Continuation
    ) {
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        tcp.connectionTimeout = 4
        let params = NWParameters(tls: nil, tcp: tcp)
        if requireWiFi {
            params.requiredInterfaceType = .wifi
        }
        params.preferNoProxies = true
        self.connection = NWConnection(host: .ipv4(host), port: port, using: params)
        self.credential = credential
        self.key = SymmetricKey(data: credential.token)
        self.sn = sn
        self.preset = preset
        self.continuation = continuation
    }

    func start() {
        queue.async { [weak self] in
            guard let self, !self.stopped else { return }
            self.connection.stateUpdateHandler = { [weak self] state in
                guard let self else { return }
                switch state {
                case .failed:
                    self.finish(throwing: WaterLANError.unreachable)
                case .cancelled:
                    self.finish(throwing: nil)
                default:
                    break
                }
            }
            self.connection.start(queue: self.queue)
            self.resetWatchdog(seconds: 6)
            self.receiveLoop()
        }
    }

    func stop() {
        queue.async { [weak self] in
            self?.finish(throwing: nil)
        }
    }

    private func resetWatchdog(seconds: TimeInterval) {
        watchdog?.cancel()
        let item = DispatchWorkItem { [weak self] in
            self?.finish(throwing: WaterLANError.timedOut)
        }
        watchdog = item
        queue.asyncAfter(deadline: .now() + seconds, execute: item)
    }

    private func receiveLoop() {
        guard !stopped else { return }
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, isComplete, error in
            guard let self, !self.stopped else { return }
            if error != nil {
                self.finish(throwing: WaterLANError.unreachable)
                return
            }
            if let data, !data.isEmpty {
                self.buffer.append(data)
                if !self.processBuffer() {
                    return
                }
            }
            if isComplete {
                self.finish(throwing: WaterLANError.unreachable)
                return
            }
            self.receiveLoop()
        }
    }

    private func processBuffer() -> Bool {
        while !stopped {
            switch phase {
            case .challenge:
                guard let nl = buffer.firstIndex(of: 0x0A) else {
                    if buffer.count > 64 {
                        finish(throwing: WaterLANError.invalidChallenge)
                        return false
                    }
                    return true
                }
                let line = Data(buffer[buffer.startIndex..<nl])
                buffer.removeSubrange(buffer.startIndex...nl)
                guard let parsed = try? WaterLANWire.challenge(from: line),
                      let decoded = try? DeviceHex.decode(parsed),
                      decoded.count >= 8
                else {
                    finish(throwing: WaterLANError.invalidChallenge)
                    return false
                }
                challenge = parsed
                challengePrefix = Data(decoded.prefix(8))
                deriveSessionKeys()
                phase = .ack
                if !sendStartCommand() {
                    return false
                }
                resetWatchdog(seconds: 6)

            case .ack:
                guard let nl = buffer.firstIndex(of: 0x0A) else {
                    if buffer.count > 2048 {
                        finish(throwing: WaterLANError.malformedResponse)
                        return false
                    }
                    return true
                }
                let lineData = Data(buffer[buffer.startIndex..<nl])
                buffer.removeSubrange(buffer.startIndex...nl)
                guard let raw = String(data: lineData, encoding: .utf8),
                      let plain = try? DeviceCipher.open(
                          keyHex: credential.tokenHex,
                          aad: "\(sn):\(challenge):stream-out",
                          rawEnvelope: raw
                      ),
                      let obj = try? JSONSerialization.jsonObject(with: plain) as? [String: Any],
                      obj["ok"] as? Bool == true
                else {
                    finish(throwing: WaterLANError.deviceRefused)
                    return false
                }
                protoVersion = (obj["proto"] as? Int) ?? 1
                phase = .frames
                resetWatchdog(seconds: 6)

            case .frames:
                guard buffer.count >= 4 else { return true }
                let bodyLen =
                    (Int(buffer[buffer.startIndex]) << 24)
                    | (Int(buffer[buffer.startIndex + 1]) << 16)
                    | (Int(buffer[buffer.startIndex + 2]) << 8)
                    | Int(buffer[buffer.startIndex + 3])
                guard bodyLen >= 34, bodyLen <= 400 * 1024 else {
                    finish(throwing: WaterLANError.malformedResponse)
                    return false
                }
                let totalLen = 4 + bodyLen
                guard buffer.count >= totalLen else { return true }

                let body = Data(buffer[(buffer.startIndex + 4)..<(buffer.startIndex + totalLen)])
                buffer.removeSubrange(buffer.startIndex..<(buffer.startIndex + totalLen))

                guard let frame = decryptFrame(body: body) else {
                    finish(throwing: WaterLANError.malformedResponse)
                    return false
                }
                resetWatchdog(seconds: 5)
                continuation.yield(frame)
            }
        }
        return false
    }

    private func deriveSessionKeys() {
        var encInput = Data(credential.token)
        encInput.append(Data(challenge.utf8))
        encInput.append(Data(":stream-enc-v2".utf8))
        encKeyBytes = Data(SHA256.hash(data: encInput))

        var macInput = Data(credential.token)
        macInput.append(Data(challenge.utf8))
        macInput.append(Data(":stream-mac-v2".utf8))
        macKey = SymmetricKey(data: Data(SHA256.hash(data: macInput)))
    }

    private func sendStartCommand() -> Bool {
        let request: [String: Any] = [
            "v": 1,
            "size": preset.rawValue,
            "quality": preset.quality,
        ]
        guard let plain = try? JSONSerialization.data(withJSONObject: request),
              let envelope = try? DeviceCipher.seal(
                  keyHex: credential.tokenHex,
                  aad: "\(sn):\(challenge):stream-in",
                  plaintext: plain
              )
        else {
            finish(throwing: WaterLANError.invalidCredential)
            return false
        }
        var payload = Data(envelope.utf8)
        payload.append(0x0A)
        connection.send(content: payload, completion: .contentProcessed { [weak self] error in
            if error != nil {
                self?.finish(throwing: WaterLANError.unreachable)
            }
        })
        return true
    }

    private func decryptFrame(body: Data) -> WaterStreamFrame? {
        let seq = sequence
        sequence &+= 1
        let aad = Data("\(sn):\(challenge):frame:\(seq)".utf8)

        let plain: Data
        if protoVersion >= 2 {
            // proto v2: [iv16 (16)][ciphertext][tag16 (16)] using AES-256-CTR + HMAC-SHA256
            guard body.count >= 40 else { return nil }
            let iv = body.prefix(16)
            var expectedIV = Data(capacity: 16)
            expectedIV.append(challengePrefix)
            var seqBE = seq.bigEndian
            withUnsafeBytes(of: &seqBE) { expectedIV.append(contentsOf: $0) }
            expectedIV.append(contentsOf: [0, 0, 0, 0])
            guard iv == expectedIV else { return nil }

            let cipherLen = body.count - 32
            let ciphertext = body[16..<(16 + cipherLen)]
            let tag = body[(16 + cipherLen)..<body.count]

            var hmac = HMAC<SHA256>(key: macKey)
            hmac.update(data: iv)
            hmac.update(data: aad)
            hmac.update(data: ciphertext)
            let digest = Data(hmac.finalize()).prefix(16)
            guard constantTimeEqual(digest, Data(tag)) else { return nil }

            guard let decrypted = aes256CTR(
                key: encKeyBytes,
                iv: Data(iv),
                input: Data(ciphertext)
            ) else {
                return nil
            }
            plain = decrypted
        } else {
            // proto v1 fallback: AES-256-GCM
            guard body.count >= 32 else { return nil }
            let nonceData = body.prefix(12)
            var expectedNonce = Data(capacity: 12)
            expectedNonce.append(challengePrefix)
            var seqBE = seq.bigEndian
            withUnsafeBytes(of: &seqBE) { expectedNonce.append(contentsOf: $0) }
            guard nonceData == expectedNonce else { return nil }

            guard let box = try? AES.GCM.SealedBox(combined: body),
                  let opened = try? AES.GCM.open(box, using: key, authenticating: aad)
            else {
                return nil
            }
            plain = opened
        }

        guard plain.count > 8 else { return nil }
        let width = (Int(plain[0]) << 8) | Int(plain[1])
        let height = (Int(plain[2]) << 8) | Int(plain[3])
        let jpeg = plain.subdata(in: 4..<plain.count)
        guard width > 0, height > 0,
              jpeg.count >= 4,
              jpeg[0] == 0xFF, jpeg[1] == 0xD8,
              jpeg[jpeg.count - 2] == 0xFF, jpeg[jpeg.count - 1] == 0xD9
        else {
            return nil
        }

        let now = CFAbsoluteTimeGetCurrent()
        frameTimes.append(now)
        if frameTimes.count > 20 {
            frameTimes.removeFirst(frameTimes.count - 20)
        }
        let fps: Double
        if frameTimes.count >= 2, let first = frameTimes.first, now > first {
            fps = Double(frameTimes.count - 1) / (now - first)
        } else {
            fps = 0
        }

        return WaterStreamFrame(
            width: width,
            height: height,
            jpegData: jpeg,
            sequence: seq,
            fps: fps
        )
    }

    private func constantTimeEqual(_ a: Data, _ b: Data) -> Bool {
        guard a.count == b.count else { return false }
        var diff: UInt8 = 0
        for (x, y) in zip(a, b) {
            diff |= x ^ y
        }
        return diff == 0
    }

    private func aes256CTR(key: Data, iv: Data, input: Data) -> Data? {
        guard key.count == kCCKeySizeAES256, iv.count == kCCBlockSizeAES128 else { return nil }
        var cryptor: CCCryptorRef?
        let createStatus = key.withUnsafeBytes { keyPtr in
            iv.withUnsafeBytes { ivPtr in
                CCCryptorCreateWithMode(
                    CCOperation(kCCDecrypt),
                    CCMode(kCCModeCTR),
                    CCAlgorithm(kCCAlgorithmAES),
                    CCPadding(ccNoPadding),
                    ivPtr.baseAddress,
                    keyPtr.baseAddress,
                    key.count,
                    nil,
                    0,
                    0,
                    CCModeOptions(kCCModeOptionCTR_BE),
                    &cryptor
                )
            }
        }
        guard createStatus == kCCSuccess, let cryptor else { return nil }
        defer { CCCryptorRelease(cryptor) }

        let outLen = input.count
        var output = Data(count: outLen)
        var moved = 0
        let updateStatus = input.withUnsafeBytes { inPtr in
            output.withUnsafeMutableBytes { outPtr in
                CCCryptorUpdate(
                    cryptor,
                    inPtr.baseAddress,
                    outLen,
                    outPtr.baseAddress,
                    outLen,
                    &moved
                )
            }
        }
        guard updateStatus == kCCSuccess, moved == input.count else { return nil }
        return output
    }

    private func finish(throwing error: Error?) {
        guard !stopped else { return }
        stopped = true
        watchdog?.cancel()
        watchdog = nil
        connection.stateUpdateHandler = nil
        connection.cancel()
        if let error {
            continuation.finish(throwing: error)
        } else {
            continuation.finish()
        }
    }
}
