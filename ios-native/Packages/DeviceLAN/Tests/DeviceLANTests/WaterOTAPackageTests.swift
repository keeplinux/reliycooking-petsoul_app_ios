import CryptoKit
import DeviceProtocol
import Foundation
import Testing
@testable import DeviceLAN

@Suite("Water OTA package")
struct WaterOTAPackageTests {
    @Test("A correctly signed package is accepted and keeps its snapshot")
    func validPackage() throws {
        let fixture = try makeWaterOTAImage()
        let package = try WaterOTAPackage(
            bytes: fixture.bytes,
            publicKey: fixture.key.publicKey.x963Representation
        )
        #expect(package.header.v == 1)
        #expect(package.header.board == WaterOTAPackage.supportedBoard)
        #expect(package.header.build == 2)
        #expect(package.header.size == fixture.image.count)
        #expect(package.image == fixture.image)
        #expect(package.manifest.first == 0x7B)
        #expect(package.manifest.last == 0x7D)
    }

    @Test("The same snapshot loads from a file within the size cap")
    func fileLoad() throws {
        let fixture = try makeWaterOTAImage()
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("water-ota-\(UUID().uuidString).waterota")
        defer { try? FileManager.default.removeItem(at: url) }
        try fixture.bytes.write(to: url)

        let package = try WaterOTAPackage.load(
            from: url,
            publicKey: fixture.key.publicKey.x963Representation
        )
        #expect(package.image == fixture.image)
        #expect(package.header.build == 2)
    }

    @Test("The bundled firmware trust key is a valid P-256 public key")
    func bundledKey() throws {
        let key = try WaterOTAPublicKey.bundled()
        #expect(key.count == 65)
        let parsed = try P256.Signing.PublicKey(x963Representation: key)
        #expect(parsed.x963Representation == key)
    }

    @Test("Tampered images, wrong signers, and trailing data are rejected")
    func tampering() throws {
        let fixture = try makeWaterOTAImage()
        var tampered = fixture.bytes
        tampered[tampered.count - 1] ^= 0x01
        #expect(throws: WaterOTAPackageError.invalid) {
            try WaterOTAPackage(
                bytes: tampered,
                publicKey: fixture.key.publicKey.x963Representation
            )
        }

        let otherSigner = try makeWaterOTAImage(signer: P256.Signing.PrivateKey())
        #expect(throws: WaterOTAPackageError.invalid) {
            try WaterOTAPackage(
                bytes: otherSigner.bytes,
                publicKey: fixture.key.publicKey.x963Representation
            )
        }

        var trailing = fixture.bytes
        trailing.append(0x00)
        #expect(throws: WaterOTAPackageError.invalid) {
            try WaterOTAPackage(
                bytes: trailing,
                publicKey: fixture.key.publicKey.x963Representation
            )
        }
    }

    @Test("Board, version, size, digest, and field-count limits are enforced")
    func limits() throws {
        let fixture = try makeWaterOTAImage()
        let key = fixture.key.publicKey.x963Representation
        let invalid: [WaterOTAImageFixture] = [
            try makeWaterOTAImage(board: "other-board", key: fixture.key),
            try makeWaterOTAImage(buildText: "0", key: fixture.key),
            try makeWaterOTAImage(buildText: "2.0", key: fixture.key),
            try makeWaterOTAImage(key: fixture.key, sizeOverride: fixture.image.count + 1),
            try makeWaterOTAImage(key: fixture.key, digestOverride: String(repeating: "0", count: 64)),
            try makeWaterOTAImage(key: fixture.key, extraField: "\"extra\":1"),
        ]
        for image in invalid {
            #expect(throws: WaterOTAPackageError.invalid) {
                try WaterOTAPackage(bytes: image.bytes, publicKey: key)
            }
        }
    }

    @Test("A malformed public key is reported separately")
    func malformedPublicKey() throws {
        let fixture = try makeWaterOTAImage()
        #expect(throws: WaterOTAPackageError.publicKeyUnavailable) {
            try WaterOTAPackage(bytes: fixture.bytes, publicKey: Data([1, 2, 3]))
        }
    }
}
