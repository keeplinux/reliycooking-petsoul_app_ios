import Foundation

public enum DeviceHex {
    private static func isHexByte(_ byte: UInt8) -> Bool {
        (48...57).contains(byte) || (65...70).contains(byte) || (97...102).contains(byte)
    }

    public static func encode(_ data: Data) -> String {
        data.map { String(format: "%02x", $0) }.joined()
    }

    public static func decode(_ text: String) throws -> Data {
        let bytes = Array(text.utf8)
        guard !bytes.isEmpty, bytes.count.isMultiple(of: 2), bytes.allSatisfy(isHexByte) else {
            throw DeviceProtocolError.invalidHex
        }
        var result = Data()
        result.reserveCapacity(bytes.count / 2)
        for index in stride(from: 0, to: bytes.count, by: 2) {
            let pair = String(decoding: bytes[index...index + 1], as: UTF8.self)
            guard let value = UInt8(pair, radix: 16) else {
                throw DeviceProtocolError.invalidHex
            }
            result.append(value)
        }
        return result
    }

    public static func isValidKey(_ text: String) -> Bool {
        text.utf8.count == 64 && text.utf8.allSatisfy(isHexByte)
    }
}
