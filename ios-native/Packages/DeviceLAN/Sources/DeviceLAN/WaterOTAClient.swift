import CryptoKit
import DeviceProtocol
import Foundation

/// One foreground OTA transfer on the dedicated encrypted port.
///
/// The first manifest frame is sent with offset zero, then each 4096-byte
/// image chunk is acknowledged by offset, and finally COMMIT is sent. Frames
/// are never retried. If the connection or receipt fails after COMMIT, the
/// caller must query the device version instead of assuming the update failed.
@MainActor
public final class WaterOTAClient {
    public static let port: UInt16 = 42832
    public static let chunkSize = 4096

    private struct Reply: Decodable {
        let ok: Bool
        let offset: Int?
        let error: String?
    }

    private let factory: any WaterOTAChannelFactory
    private let timeout: TimeInterval
    private var channel: (any WaterOTAChannel)?
    private var running = false
    private var cancelling = false

    public init(
        factory: any WaterOTAChannelFactory = NetworkWaterOTAChannelFactory(),
        timeout: TimeInterval = 30
    ) {
        self.factory = factory
        self.timeout = timeout
    }

    public func transfer(
        credential: DeviceCredential,
        sn: String,
        package: WaterOTAPackage,
        current: WaterLANOTAStatus,
        onProgress: @escaping @MainActor (Int, Int) -> Void
    ) async throws -> WaterOTAReceipt {
        guard !running else { throw WaterOTAError.busy }
        guard WaterLANWire.isValidSerial(sn) else {
            throw WaterOTAError.invalidPackage
        }
        guard package.header.board == current.board else {
            throw WaterOTAError.invalidPackage
        }
        guard package.header.build > current.build else {
            throw WaterOTAError.version
        }
        guard current.ready, current.confirmed else {
            throw WaterOTAError.busy
        }

        running = true
        cancelling = false
        defer {
            channel?.close()
            channel = nil
            running = false
            cancelling = false
        }

        let opened: any WaterOTAChannel
        do {
            opened = try await factory.makeChannel(
                host: credential.ip,
                port: Self.port,
                timeout: timeout
            )
        } catch let error as WaterOTAError {
            throw error
        } catch {
            throw WaterOTAError.unreachable
        }
        channel = opened
        if cancelling { throw WaterOTAError.cancelled }

        let challengeData = try await opened.read(count: 33)
        guard let challenge = Self.challenge(from: challengeData) else {
            throw WaterOTAError.invalidResponse
        }
        let aadPrefix = "\(sn):\(challenge):ota-"
        let key = SymmetricKey(data: credential.token)
        let image = package.image
        let total = image.count
        var sequence = 0
        var expected = 0
        var committing = false

        do {
            try await exchange(
                channel: opened,
                key: key,
                aadPrefix: aadPrefix,
                sequence: sequence,
                plaintext: package.manifest,
                expectedOffset: 0
            )
            sequence = 1
            onProgress(0, total)

            while expected < total {
                if cancelling { throw WaterOTAError.cancelled }
                let end = min(expected + Self.chunkSize, total)
                let chunk = Data(image[expected..<end])
                try await exchange(
                    channel: opened,
                    key: key,
                    aadPrefix: aadPrefix,
                    sequence: sequence,
                    plaintext: chunk,
                    expectedOffset: end
                )
                sequence += 1
                expected = end
                onProgress(expected, total)
            }

            if cancelling { throw WaterOTAError.cancelled }
            committing = true
            try await exchange(
                channel: opened,
                key: key,
                aadPrefix: aadPrefix,
                sequence: sequence,
                plaintext: Data("COMMIT".utf8),
                expectedOffset: total
            )
            return WaterOTAReceipt(
                build: package.header.build,
                imageSize: total
            )
        } catch let error as WaterOTAError {
            if cancelling {
                throw committing ? WaterOTAError.commitUnknown : WaterOTAError.cancelled
            }
            if committing, !Self.isDeviceRefusal(error) {
                throw WaterOTAError.commitUnknown
            }
            throw error
        } catch {
            if cancelling {
                throw committing ? WaterOTAError.commitUnknown : WaterOTAError.cancelled
            }
            throw committing ? WaterOTAError.commitUnknown : WaterOTAError.unreachable
        }
    }

    public func cancel() {
        guard running else { return }
        cancelling = true
        channel?.close()
    }

    private func exchange(
        channel: any WaterOTAChannel,
        key: SymmetricKey,
        aadPrefix: String,
        sequence: Int,
        plaintext: Data,
        expectedOffset: Int
    ) async throws {
        let sealed: AES.GCM.SealedBox
        do {
            sealed = try AES.GCM.seal(
                plaintext,
                using: key,
                authenticating: Data("\(aadPrefix)in:\(sequence)".utf8)
            )
        } catch {
            throw WaterOTAError.invalidResponse
        }
        guard let combined = sealed.combined,
              combined.count <= Int(UInt32.max)
        else {
            throw WaterOTAError.invalidResponse
        }

        var frame = Data(capacity: 4 + combined.count)
        var length = UInt32(combined.count).bigEndian
        withUnsafeBytes(of: &length) { bytes in
            frame.append(contentsOf: bytes)
        }
        frame.append(combined)

        try await channel.write(frame)
        let lengthBytes = try await channel.read(count: 4)
        let size = lengthBytes.reduce(0) { $0 * 256 + Int($1) }
        guard (29...1024).contains(size) else {
            throw WaterOTAError.invalidResponse
        }
        let packet = try await channel.read(count: size)
        guard let box = try? AES.GCM.SealedBox(combined: packet),
              let replyData = try? AES.GCM.open(
                  box,
                  using: key,
                  authenticating: Data("\(aadPrefix)out:\(sequence)".utf8)
              ),
              let reply = try? JSONDecoder().decode(Reply.self, from: replyData)
        else {
            throw WaterOTAError.invalidResponse
        }

        if !reply.ok {
            throw Self.error(forDeviceCode: reply.error)
        }
        guard reply.offset == expectedOffset else {
            throw WaterOTAError.invalidResponse
        }
    }

    private static func challenge(from data: Data) -> String? {
        guard data.count == 33, data.last == 0x0A else { return nil }
        let body = data.dropLast()
        guard body.allSatisfy({
            (48...57).contains($0) || (97...102).contains($0)
        }) else {
            return nil
        }
        return String(decoding: body, as: UTF8.self)
    }

    private static func error(forDeviceCode code: String?) -> WaterOTAError {
        switch code {
        case "BUSY": .busy
        case "INVALID": .invalidPackage
        case "VERSION": .version
        case "WRITE": .write
        case "VERIFY": .verify
        case "UNAVAILABLE": .unavailable
        default: .invalidResponse
        }
    }

    private static func isDeviceRefusal(_ error: WaterOTAError) -> Bool {
        switch error {
        case .busy, .invalidPackage, .version, .write, .verify, .unavailable:
            true
        default:
            false
        }
    }
}
