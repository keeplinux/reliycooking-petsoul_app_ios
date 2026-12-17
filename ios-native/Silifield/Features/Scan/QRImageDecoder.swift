import CoreImage
import Foundation

enum QRImageDecoder {
    static func decode(data: Data) -> String? {
        guard let image = CIImage(
            data: data,
            options: [.applyOrientationProperty: true]
        ) else {
            return nil
        }
        let detector = CIDetector(
            ofType: CIDetectorTypeQRCode,
            context: CIContext(),
            options: [CIDetectorAccuracy: CIDetectorAccuracyHigh]
        )
        let features = detector?.features(in: image) ?? []
        return features
            .compactMap { ($0 as? CIQRCodeFeature)?.messageString }
            .first
    }
}
