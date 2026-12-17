import CryptoKit
import Foundation
import Security

/// BLE GATT identifiers shared with the firmware and the existing Web client.
public enum DeviceUUID {
    public static let service = "28a00001-8c31-4a3b-9d61-425350455431"
    public static let info = "28a00002-8c31-4a3b-9d61-425350455431"
    public static let config = "28a00003-8c31-4a3b-9d61-425350455431"
    public static let status = "28a00004-8c31-4a3b-9d61-425350455431"
    public static let control = "28a00005-8c31-4a3b-9d61-425350455431"
    public static let state = "28a00006-8c31-4a3b-9d61-425350455431"
}

/// Encryption envelope used by both BLE configuration and LAN control.
///
/// This is a byte-for-byte port of `src/platform/deviceProtocol.ts`. The envelope
/// is intentionally assembled by hand so the field order and hex formatting stay
/// stable across clients and easy to inspect in firmware logs.
public enum DeviceCipher {
    private struct Envelope: Decodable {
        let v: Int
        let nonce: String
        let cipher: String
    }

    public static func seal(
        keyHex: String,
        aad: String,
        plaintext: Data,
        nonce nonceData: Data? = nil
    ) throws -> String {
        guard DeviceHex.isValidKey(keyHex) else {
            throw DeviceProtocolError.invalidKey
        }
        let key = try SymmetricKey(data: DeviceHex.decode(keyHex))
        let nonceBytes = try nonceData ?? randomBytes(count: 12)
        guard nonceBytes.count == 12 else {
            throw DeviceProtocolError.invalidEnvelope
        }
        let sealed = try AES.GCM.seal(
            plaintext,
            using: key,
            nonce: try AES.GCM.Nonce(data: nonceBytes),
            authenticating: Data(aad.utf8)
        )
        let combinedCipher = sealed.ciphertext + sealed.tag
        return #"{"v":1,"nonce":"\#(DeviceHex.encode(nonceBytes))","cipher":"\#(DeviceHex.encode(combinedCipher))"}"#
    }

    public static func open(
        keyHex: String,
        aad: String,
        rawEnvelope: String
    ) throws -> Data {
        guard DeviceHex.isValidKey(keyHex) else {
            throw DeviceProtocolError.invalidKey
        }
        guard let envelopeData = rawEnvelope.data(using: .utf8),
              let envelope = try? JSONDecoder().decode(Envelope.self, from: envelopeData),
              envelope.v == 1,
              envelope.nonce.utf8.count == 24,
              envelope.cipher.utf8.count <= 4096
        else {
            throw DeviceProtocolError.invalidEnvelope
        }
        let nonce = try DeviceHex.decode(envelope.nonce)
        let combined = try DeviceHex.decode(envelope.cipher)
        guard nonce.count == 12, combined.count >= 16 else {
            throw DeviceProtocolError.invalidEnvelope
        }
        let key = try SymmetricKey(data: DeviceHex.decode(keyHex))
        let ciphertext = combined.prefix(combined.count - 16)
        let tag = combined.suffix(16)
        do {
            let box = try AES.GCM.SealedBox(
                nonce: try AES.GCM.Nonce(data: nonce),
                ciphertext: Data(ciphertext),
                tag: Data(tag)
            )
            return try AES.GCM.open(box, using: key, authenticating: Data(aad.utf8))
        } catch {
            throw DeviceProtocolError.authenticationFailed
        }
    }

    private static func randomBytes(count: Int) throws -> Data {
        var bytes = [UInt8](repeating: 0, count: count)
        let status = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        guard status == errSecSuccess else {
            throw DeviceProtocolError.randomSourceFailed
        }
        return Data(bytes)
    }
}

/// BLE packet framing: a one-byte index, a one-byte final flag, then up to 18
/// UTF-8 payload bytes. A malformed packet resets the reader so a half-finished
/// message can never shift the next message's framing.
public enum DeviceFrameCodec {
    public static let maxPayloadBytes = 2048
    public static let maxChunkBytes = 18

    public static func frames(for text: String) throws -> [Data] {
        let bytes = Array(text.utf8)
        guard bytes.count <= maxPayloadBytes else {
            throw DeviceProtocolError.payloadTooLong
        }
        guard !bytes.isEmpty else { return [] }
        return try (0..<((bytes.count + maxChunkBytes - 1) / maxChunkBytes)).map { index in
            let start = index * maxChunkBytes
            let end = min(start + maxChunkBytes, bytes.count)
            guard let packetIndex = UInt8(exactly: index) else {
                throw DeviceProtocolError.payloadTooLong
            }
            var packet = Data([packetIndex, end >= bytes.count ? 1 : 0])
            packet.append(contentsOf: bytes[start..<end])
            return packet
        }
    }
}

public struct DeviceFrameReader: Sendable {
    private var bytes: [UInt8] = []
    private var expectedIndex = 0

    public init() {}

    public mutating func reset() {
        bytes.removeAll(keepingCapacity: true)
        expectedIndex = 0
    }

    public mutating func push(_ packet: Data) throws -> String? {
        guard (3...20).contains(packet.count) else {
            reset()
            throw DeviceProtocolError.invalidFrameLength
        }
        let header = Array(packet.prefix(2))
        if header[0] == 0 {
            reset()
        }
        guard Int(header[0]) == expectedIndex, header[1] <= 1 else {
            reset()
            throw DeviceProtocolError.invalidFrameOrder
        }
        expectedIndex += 1
        bytes.append(contentsOf: packet.dropFirst(2))
        guard bytes.count <= DeviceFrameCodec.maxPayloadBytes else {
            reset()
            throw DeviceProtocolError.payloadTooLong
        }
        guard header[1] == 1 else { return nil }
        let payload = Data(bytes)
        reset()
        guard let text = String(data: payload, encoding: .utf8) else {
            throw DeviceProtocolError.invalidUTF8
        }
        return text
    }
}
