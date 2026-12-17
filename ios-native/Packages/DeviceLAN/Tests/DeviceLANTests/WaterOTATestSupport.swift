import CryptoKit
import DeviceProtocol
import Foundation
@testable import DeviceLAN

struct WaterOTAImageFixture {
    let key: P256.Signing.PrivateKey
    let image: Data
    let bytes: Data
}

func makeWaterOTAImage(
    image: Data = Data(repeating: 0x42, count: 5000),
    buildText: String = "2",
    board: String = WaterOTAPackage.supportedBoard,
    key: P256.Signing.PrivateKey = P256.Signing.PrivateKey(),
    signer: P256.Signing.PrivateKey? = nil,
    sizeOverride: Int? = nil,
    digestOverride: String? = nil,
    extraField: String? = nil
) throws -> WaterOTAImageFixture {
    let digest = digestOverride
        ?? DeviceHex.encode(Data(SHA256.hash(data: image)))
    let size = sizeOverride ?? image.count
    let signingKey = signer ?? key
    let signed = "WATER-OTA-1\n\(board)\n\(buildText)\n\(size)\n\(digest)\n"
    let signature = DeviceHex.encode(
        Data(try signingKey.signature(for: Data(signed.utf8)).derRepresentation)
    )

    var fields = [
        "\"v\":1",
        "\"board\":\"\(board)\"",
        "\"build\":\(buildText)",
        "\"size\":\(size)",
        "\"sha256\":\"\(digest)\"",
        "\"signature\":\"\(signature)\"",
    ]
    if let extraField { fields.append(extraField) }
    let manifest = Data(("{" + fields.joined(separator: ",") + "}").utf8)
    var bytes = manifest
    bytes.append(0x0A)
    bytes.append(image)
    return WaterOTAImageFixture(key: key, image: image, bytes: bytes)
}
