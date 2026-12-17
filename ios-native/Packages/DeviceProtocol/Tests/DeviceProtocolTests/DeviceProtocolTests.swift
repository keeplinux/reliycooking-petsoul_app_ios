import Foundation
import Testing
@testable import DeviceProtocol

private struct Fixture: Decodable {
    let key: String
    let nonce: String
    let aad: String
    let plaintext: String
    let envelope: String
    let frameText: String
    let framePackets: [String]
}

@Suite("Device protocol parity")
struct DeviceProtocolTests {
    private func fixture() throws -> Fixture {
        let url = try #require(
            Bundle.module.url(
                forResource: "aes-gcm-v1",
                withExtension: "json",
                subdirectory: "Fixtures"
            )
        )
        return try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: url))
    }

    @Test("Node AES-256-GCM fixture decrypts with CryptoKit")
    func decryptNodeFixture() throws {
        let fixture = try fixture()
        let plain = try DeviceCipher.open(
            keyHex: fixture.key,
            aad: fixture.aad,
            rawEnvelope: fixture.envelope
        )
        #expect(String(decoding: plain, as: UTF8.self) == fixture.plaintext)
    }

    @Test("Sending with a fixed nonce reproduces the Node envelope byte for byte")
    func sealMatchesNodeFixture() throws {
        let fixture = try fixture()
        let envelope = try DeviceCipher.seal(
            keyHex: fixture.key,
            aad: fixture.aad,
            plaintext: Data(fixture.plaintext.utf8),
            nonce: try DeviceHex.decode(fixture.nonce)
        )
        #expect(envelope == fixture.envelope)
    }

    @Test("A different AAD fails authentication")
    func authenticationFailure() throws {
        let fixture = try fixture()
        do {
            _ = try DeviceCipher.open(
                keyHex: fixture.key,
                aad: "wrong-aad",
                rawEnvelope: fixture.envelope
            )
            Issue.record("Expected authentication failure")
        } catch let error as DeviceProtocolError {
            #expect(error == .authenticationFailed)
        }
    }

    @Test("Malformed envelopes and keys are rejected")
    func malformedInputs() throws {
        let fixture = try fixture()
        #expect(throws: DeviceProtocolError.invalidEnvelope) {
            _ = try DeviceCipher.open(keyHex: fixture.key, aad: fixture.aad, rawEnvelope: #"{"v":2}"#)
        }
        #expect(throws: DeviceProtocolError.invalidKey) {
            _ = try DeviceCipher.open(keyHex: "abcd", aad: fixture.aad, rawEnvelope: fixture.envelope)
        }
    }

    @Test("Packet framing matches the independent Node fixture")
    func frameParity() throws {
        let fixture = try fixture()
        let packets = try DeviceFrameCodec.frames(for: fixture.frameText)
        #expect(packets.map(DeviceHex.encode) == fixture.framePackets)

        var reader = DeviceFrameReader()
        var completed: String?
        for packet in packets {
            completed = try reader.push(packet)
        }
        #expect(completed == fixture.frameText)
    }

    @Test("A broken packet resets framing and cannot contaminate the next message")
    func frameResynchronization() throws {
        var reader = DeviceFrameReader()
        let first = try #require(
            DeviceFrameCodec.frames(for: "first message extended beyond one packet").first
        )
        let second = try DeviceFrameCodec.frames(for: "second message")
        #expect(try reader.push(first) == nil)

        do {
            _ = try reader.push(Data([9, 0, 65]))
            Issue.record("Expected invalid frame order")
        } catch let error as DeviceProtocolError {
            #expect(error == .invalidFrameOrder)
        }

        var reassembled: String?
        for packet in second {
            reassembled = try reader.push(packet)
        }
        #expect(reassembled == "second message")
    }

    @Test("Payload limit matches the device protocol")
    func payloadLimit() {
        let tooLong = String(repeating: "a", count: 2049)
        #expect(throws: DeviceProtocolError.payloadTooLong) {
            _ = try DeviceFrameCodec.frames(for: tooLong)
        }
    }
}
