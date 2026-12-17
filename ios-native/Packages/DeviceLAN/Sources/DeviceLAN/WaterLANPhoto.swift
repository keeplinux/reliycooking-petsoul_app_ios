import Foundation

public struct WaterLANPhotoSummary: Equatable, Identifiable, Sendable {
    public let id: Int
    public let uptime: Int
    public let bytes: Int
    public let width: Int
    public let height: Int

    public init(
        id: Int,
        uptime: Int,
        bytes: Int,
        width: Int,
        height: Int
    ) {
        self.id = id
        self.uptime = uptime
        self.bytes = bytes
        self.width = width
        self.height = height
    }
}

public struct WaterLANPhotoChunk: Equatable, Sendable {
    public let id: Int
    public let uptime: Int
    public let width: Int
    public let height: Int
    public let index: Int
    public let total: Int
    public let isJPEG: Bool
    public let data: Data

    public init(
        id: Int,
        uptime: Int,
        width: Int,
        height: Int,
        index: Int,
        total: Int,
        isJPEG: Bool,
        data: Data
    ) {
        self.id = id
        self.uptime = uptime
        self.width = width
        self.height = height
        self.index = index
        self.total = total
        self.isJPEG = isJPEG
        self.data = data
    }
}

public struct WaterLANPhotoCapture: Equatable, Sendable {
    public let id: Int
    public let uptime: Int
    public let width: Int
    public let height: Int
    public let isJPEG: Bool
    public let data: Data

    public init(
        id: Int,
        uptime: Int,
        width: Int,
        height: Int,
        isJPEG: Bool,
        data: Data
    ) {
        self.id = id
        self.uptime = uptime
        self.width = width
        self.height = height
        self.isJPEG = isJPEG
        self.data = data
    }
}

public enum WaterLANPhotoDecoder {
    public static let maximumPixels = 320 * 240

    /// Decodes the device's 3-byte RGB565 run-length records to RGBA8.
    public static func decodeRGB565RLE(
        _ data: Data,
        width: Int,
        height: Int
    ) throws -> Data {
        guard width > 0, height > 0, width * height <= maximumPixels else {
            throw WaterLANError.malformedResponse
        }
        guard data.count.isMultiple(of: 3) else {
            throw WaterLANError.malformedResponse
        }
        let total = width * height
        var pixels = [UInt8](repeating: 0, count: total * 4)
        let bytes = [UInt8](data)
        var filled = 0
        var cursor = 0
        while cursor < bytes.count {
            let run = Int(bytes[cursor])
            guard run > 0, filled + run <= total else {
                throw WaterLANError.malformedResponse
            }
            let value = (UInt16(bytes[cursor + 1]) << 8) | UInt16(bytes[cursor + 2])
            let red = (value >> 11) & 0x1F
            let green = (value >> 5) & 0x3F
            let blue = value & 0x1F
            let r = UInt8((red << 3) | (red >> 2))
            let g = UInt8((green << 2) | (green >> 4))
            let b = UInt8((blue << 3) | (blue >> 2))
            for _ in 0..<run {
                let offset = filled * 4
                pixels[offset] = r
                pixels[offset + 1] = g
                pixels[offset + 2] = b
                pixels[offset + 3] = 255
                filled += 1
            }
            cursor += 3
        }
        guard filled == total else {
            throw WaterLANError.malformedResponse
        }
        return Data(pixels)
    }
}

/// Accumulates one photo from sequential receipt chunks, bound to the same id
/// and dimensions. JPEG chunks are limited to 128 KiB and RLE to 320×240.
public struct WaterLANPhotoAssembler {
    public static let maximumJPEGBytes = 128 * 1024
    public static let maximumJPEGChunks = 328
    public static let maximumRLEChunks = 32
    public static let maximumListEntries = 32

    private let first: WaterLANPhotoChunk
    private var output: Data
    public private(set) var nextIndex: Int

    public var total: Int { first.total }
    public var isComplete: Bool { nextIndex >= first.total }

    public init(first: WaterLANPhotoChunk) throws {
        let maxChunks = first.isJPEG
            ? Self.maximumJPEGChunks
            : Self.maximumRLEChunks
        guard first.index == 0,
              (1...maxChunks).contains(first.total),
              !first.data.isEmpty
        else {
            throw WaterLANError.malformedResponse
        }
        self.first = first
        output = first.data
        nextIndex = 1
    }

    public mutating func append(_ chunk: WaterLANPhotoChunk) throws {
        guard !isComplete,
              chunk.index == nextIndex,
              chunk.id == first.id,
              chunk.uptime == first.uptime,
              chunk.width == first.width,
              chunk.height == first.height,
              chunk.total == first.total,
              chunk.isJPEG == first.isJPEG,
              !chunk.data.isEmpty
        else {
            throw WaterLANError.malformedResponse
        }
        if first.isJPEG {
            guard output.count + chunk.data.count <= Self.maximumJPEGBytes else {
                throw WaterLANError.malformedResponse
            }
        }
        output.append(chunk.data)
        nextIndex += 1
    }

    public func finish() throws -> WaterLANPhotoCapture {
        guard isComplete else {
            throw WaterLANError.malformedResponse
        }
        if first.isJPEG {
            guard first.width == 640,
                  first.height == 480,
                  output.count <= Self.maximumJPEGBytes
            else {
                throw WaterLANError.malformedResponse
            }
        } else {
            guard first.width * first.height <= WaterLANPhotoDecoder.maximumPixels
            else {
                throw WaterLANError.malformedResponse
            }
            _ = try WaterLANPhotoDecoder.decodeRGB565RLE(
                output,
                width: first.width,
                height: first.height
            )
        }
        return WaterLANPhotoCapture(
            id: first.id,
            uptime: first.uptime,
            width: first.width,
            height: first.height,
            isJPEG: first.isJPEG,
            data: output
        )
    }
}
