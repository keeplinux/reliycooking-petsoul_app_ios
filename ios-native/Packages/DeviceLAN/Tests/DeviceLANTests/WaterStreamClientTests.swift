import CommonCrypto
import CryptoKit
import DeviceProtocol
import Foundation
import Network
import Testing
@testable import DeviceLAN

@Suite("Water LAN high-speed video stream")
struct WaterStreamClientTests {
    @Test("Stream client completes handshake and decrypts proto v2 AES-CTR+HMAC frames")
    func handshakeAndDecryptProtoV2Frames() async throws {
        let keyHex = String(repeating: "2a", count: 32)
        let keyData = try DeviceHex.decode(keyHex)
        let sn = "SF000002"
        let challenge = "0123456789abcdef0123456789abcdef"
        let prefix = try DeviceHex.decode(String(challenge.prefix(16)))
        let fakeJPEG = Data([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0xFF, 0xD9])

        var encIn = Data(keyData)
        encIn.append(Data(challenge.utf8))
        encIn.append(Data(":stream-enc-v2".utf8))
        let encKey = Data(SHA256.hash(data: encIn))

        var macIn = Data(keyData)
        macIn.append(Data(challenge.utf8))
        macIn.append(Data(":stream-mac-v2".utf8))
        let macKey = SymmetricKey(data: Data(SHA256.hash(data: macIn)))

        let queue = DispatchQueue(label: "test.stream.server")
        let listener = try NWListener(using: .tcp, on: .any)
        let readyPort = AsyncStream<UInt16> { cont in
            listener.stateUpdateHandler = { state in
                if case .ready = state, let port = listener.port?.rawValue {
                    cont.yield(port)
                    cont.finish()
                }
            }
        }

        listener.newConnectionHandler = { conn in
            conn.start(queue: queue)
            conn.send(content: Data("\(challenge)\n".utf8), completion: .idempotent)

            conn.receive(minimumIncompleteLength: 1, maximumLength: 4096) { data, _, _, _ in
                guard let data, let nl = data.firstIndex(of: 0x0A) else { return }
                let line = String(data: data[data.startIndex..<nl], encoding: .utf8) ?? ""
                guard let reqPlain = try? DeviceCipher.open(
                    keyHex: keyHex,
                    aad: "\(sn):\(challenge):stream-in",
                    rawEnvelope: line
                ),
                    let req = try? JSONSerialization.jsonObject(with: reqPlain) as? [String: Any],
                    req["v"] as? Int == 1
                else {
                    conn.cancel()
                    return
                }
                let ackPlain = try! JSONSerialization.data(withJSONObject: [
                    "ok": true, "proto": 2, "width": 1920, "height": 1080, "fps": 15,
                ])
                let ackEnv = try! DeviceCipher.seal(
                    keyHex: keyHex,
                    aad: "\(sn):\(challenge):stream-out",
                    plaintext: ackPlain
                )
                conn.send(content: Data("\(ackEnv)\n".utf8), completion: .idempotent)

                for seq: UInt32 in 0..<3 {
                    var plain = Data()
                    var wBE = UInt16(1920).bigEndian
                    var hBE = UInt16(1080).bigEndian
                    withUnsafeBytes(of: &wBE) { plain.append(contentsOf: $0) }
                    withUnsafeBytes(of: &hBE) { plain.append(contentsOf: $0) }
                    plain.append(fakeJPEG)

                    var iv = Data(prefix)
                    var seqBE = seq.bigEndian
                    withUnsafeBytes(of: &seqBE) { iv.append(contentsOf: $0) }
                    iv.append(contentsOf: [0, 0, 0, 0])

                    var cryptor: CCCryptorRef?
                    encKey.withUnsafeBytes { kp in
                        iv.withUnsafeBytes { ip in
                            _ = CCCryptorCreateWithMode(
                                CCOperation(kCCEncrypt),
                                CCMode(kCCModeCTR),
                                CCAlgorithm(kCCAlgorithmAES),
                                CCPadding(ccNoPadding),
                                ip.baseAddress,
                                kp.baseAddress,
                                encKey.count,
                                nil,
                                0,
                                0,
                                CCModeOptions(kCCModeOptionCTR_BE),
                                &cryptor
                            )
                        }
                    }
                    let plainLen = plain.count
                    var ct = Data(count: plainLen)
                    var moved = 0
                    plain.withUnsafeBytes { inp in
                        ct.withUnsafeMutableBytes { outp in
                            _ = CCCryptorUpdate(cryptor, inp.baseAddress, plainLen, outp.baseAddress, plainLen, &moved)
                        }
                    }
                    CCCryptorRelease(cryptor)

                    var hmac = HMAC<SHA256>(key: macKey)
                    hmac.update(data: iv)
                    hmac.update(data: Data("\(sn):\(challenge):frame:\(seq)".utf8))
                    hmac.update(data: ct)
                    let tag = Data(hmac.finalize()).prefix(16)

                    let bodyLen = UInt32(iv.count + ct.count + tag.count)
                    var packet = Data()
                    var bodyLenBE = bodyLen.bigEndian
                    withUnsafeBytes(of: &bodyLenBE) { packet.append(contentsOf: $0) }
                    packet.append(iv)
                    packet.append(ct)
                    packet.append(tag)
                    conn.send(content: packet, completion: .idempotent)
                }
            }
        }
        listener.start(queue: queue)
        defer { listener.cancel() }

        var portIterator = readyPort.makeAsyncIterator()
        let port = try #require(await portIterator.next())
        let cred = try #require(DeviceCredential(ip: "192.168.3.76", tokenHex: keyHex))
        let client = WaterStreamClient(hostOverride: "127.0.0.1", port: port)
        var frames: [WaterStreamFrame] = []
        for try await frame in client.startStream(credential: cred, sn: sn, preset: .fhd) {
            frames.append(frame)
            if frames.count == 3 { break }
        }
        #expect(frames.count == 3)
        #expect(frames[0].width == 1920)
        #expect(frames[0].height == 1080)
        #expect(frames[0].jpegData == fakeJPEG)
    }
}
