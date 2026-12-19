import CryptoKit
import DeviceProtocol
import Foundation

public enum WaterOTAPackageError: Error, LocalizedError, Equatable, Sendable {
    case unreadable
    case tooLarge
    case invalid
    case publicKeyUnavailable

    public var errorDescription: String? {
        switch self {
        case .unreadable:
            "无法读取升级包，请确认文件仍然存在"
        case .tooLarge:
            "升级包过大，固件镜像最多 5 MiB"
        case .invalid:
            "升级包无效，请检查型号、文件和签名"
        case .publicKeyUnavailable:
            "升级包验签公钥缺失，无法校验"
        }
    }
}

public enum WaterOTAPublicKey {
    public static func bundled() throws -> Data {
        guard let url = Bundle.module.url(forResource: "ota-public", withExtension: "hex"),
              let text = try? String(contentsOf: url, encoding: .ascii)
        else {
            throw WaterOTAPackageError.publicKeyUnavailable
        }
        let key: Data
        do {
            key = try DeviceHex.decode(
                text.trimmingCharacters(in: .whitespacesAndNewlines)
            )
        } catch {
            throw WaterOTAPackageError.publicKeyUnavailable
        }
        guard key.count == 65 else {
            throw WaterOTAPackageError.publicKeyUnavailable
        }
        return key
    }
}

/// A signed, immutable `.waterota` snapshot. The manifest fits in 1024 bytes,
/// the image is at most 5 MiB, and the P-256 signature covers the board,
/// build, size and digest string from the packaged firmware contract.
public struct WaterOTAPackage: Sendable {
    public struct Header: Codable, Equatable, Sendable {
        public let v: Int
        public let board: String
        public let build: Int
        public let size: Int
        public let sha256: String
        public let signature: String
    }

    public static let maximumImageSize = 5_242_880
    public static let maximumManifestSize = 1024
    public static let supportedBoard = "water-s3-16-v1"
    public static let supportedBoards: Set<String> = ["water-s3-16-v1", "water-atk-s3-16-v1"]

    public let header: Header
    public let manifest: Data
    public let image: Data

    public static func load(from url: URL) throws -> WaterOTAPackage {
        try load(from: url, publicKey: WaterOTAPublicKey.bundled())
    }

    public static func load(
        from url: URL,
        publicKey: Data
    ) throws -> WaterOTAPackage {
        let handle: FileHandle
        do {
            handle = try FileHandle(forReadingFrom: url)
        } catch {
            throw WaterOTAPackageError.unreadable
        }
        defer { try? handle.close() }

        let maximumTotal = maximumManifestSize + 1 + maximumImageSize
        let data: Data
        do {
            guard try handle.seekToEnd() <= UInt64(maximumTotal) else {
                throw WaterOTAPackageError.tooLarge
            }
            try handle.seek(toOffset: 0)
            data = try handle.read(upToCount: maximumTotal + 1) ?? Data()
        } catch let error as WaterOTAPackageError {
            throw error
        } catch {
            throw WaterOTAPackageError.unreadable
        }
        guard data.count <= maximumTotal else {
            throw WaterOTAPackageError.tooLarge
        }
        return try WaterOTAPackage(bytes: data, publicKey: publicKey)
    }

    public init(bytes: Data, publicKey: Data) throws {
        let invalid = WaterOTAPackageError.invalid
        let prefix = bytes.prefix(Self.maximumManifestSize + 1)
        guard let end = prefix.firstIndex(of: 0x0A),
              bytes[..<end].allSatisfy({ $0 < 128 })
        else {
            throw invalid
        }
        manifest = Data(bytes[..<end])

        // The manifest has exactly six fields and no colons in its values.
        guard manifest.filter({ $0 == 58 }).count == 6,
              let object = try? JSONSerialization.jsonObject(with: manifest),
              let fields = object as? [String: Any],
              fields.count == 6
        else {
            throw invalid
        }
        for name in ["v", "build", "size"] {
            guard let value = fields[name] as? NSNumber,
                  !CFNumberIsFloatType(value)
            else {
                throw invalid
            }
        }

        let decoded: Header
        do {
            decoded = try JSONDecoder().decode(Header.self, from: manifest)
        } catch {
            throw invalid
        }
        header = decoded

        guard header.v == 1,
              Self.supportedBoards.contains(header.board),
              (1...2_147_483_647).contains(header.build),
              (1...Self.maximumImageSize).contains(header.size),
              bytes.count == end + 1 + header.size,
              header.signature.utf8.count <= 144,
              header.signature == header.signature.lowercased()
        else {
            throw invalid
        }
        image = Data(bytes.dropFirst(end + 1))

        guard DeviceHex.encode(Data(SHA256.hash(data: image))) == header.sha256
        else {
            throw invalid
        }
        guard let der = try? DeviceHex.decode(header.signature) else {
            throw invalid
        }
        guard let verifier = try? P256.Signing.PublicKey(
            x963Representation: publicKey
        ) else {
            throw WaterOTAPackageError.publicKeyUnavailable
        }
        let signed = "WATER-OTA-1\n\(header.board)\n\(header.build)\n\(header.size)\n\(header.sha256)\n"
        guard let signature = try? P256.Signing.ECDSASignature(derRepresentation: der),
              verifier.isValidSignature(signature, for: Data(signed.utf8))
        else {
            throw invalid
        }
    }
}
