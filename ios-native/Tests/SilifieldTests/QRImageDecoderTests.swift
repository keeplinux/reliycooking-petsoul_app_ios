import CoreImage
import CoreImage.CIFilterBuiltins
import ImageIO
import SilifieldCore
import Testing
import UniformTypeIdentifiers
@testable import Silifield

@Suite("QR image decoding")
@MainActor
struct QRImageDecoderTests {
    private final class BundleToken: NSObject {}

    private let token = String(repeating: "ab", count: 32)

    private func qrImageData(from text: String) throws -> Data {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        let output = try #require(filter.outputImage)
        let scaled = output.transformed(by: CGAffineTransform(scaleX: 8, y: 8))
        let context = CIContext()
        let image = try #require(context.createCGImage(scaled, from: scaled.extent))
        let data = NSMutableData()
        let destination = try #require(
            CGImageDestinationCreateWithData(
                data,
                UTType.png.identifier as CFString,
                1,
                nil
            )
        )
        CGImageDestinationAddImage(destination, image, nil)
        guard CGImageDestinationFinalize(destination) else {
            throw QRImageTestError.encodingFailed
        }
        return data as Data
    }

    @Test("Core Image decodes a generated QR image into a valid device payload")
    func decodesGeneratedQR() throws {
        let raw = #"{"v":1,"p":"smart-water","sn":"WATER-0001","key":"\#(token)"}"#
        let decoded = try #require(
            QRImageDecoder.decode(data: try qrImageData(from: raw))
        )
        #expect(decoded == raw)

        let payload = try #require(QrPayload.parse(decoded))
        #expect(payload.productId == "smart-water")
        #expect(payload.sn == "WATER-0001")
        #expect(payload.token == token)
    }

    @Test("Core Image decodes an independently generated QR fixture")
    func decodesFixture() throws {
        let bundle = Bundle(for: BundleToken.self)
        let url = try #require(
            bundle.url(forResource: "valid-device-qr", withExtension: "png")
                ?? bundle.url(
                    forResource: "valid-device-qr",
                    withExtension: "png",
                    subdirectory: "Fixtures"
                )
        )
        let decoded = try #require(
            QRImageDecoder.decode(data: try Data(contentsOf: url))
        )
        let payload = try #require(QrPayload.parse(decoded))
        #expect(payload.productId == "smart-water")
        #expect(payload.sn == "WATER-0001")
    }

    @Test("Non-image data is rejected")
    func rejectsNonImageData() {
        #expect(QRImageDecoder.decode(data: Data("not an image".utf8)) == nil)
        #expect(QRImageDecoder.decode(data: Data()) == nil)
    }
}

private enum QRImageTestError: Error {
    case encodingFailed
}
