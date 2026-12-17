import CoreFoundation
import DeviceProtocol
import Foundation

enum WaterLANWire {
    static let maxRequestBytes = 512
    static let challengeLineLimit = 33
    static let responseLineLimit = 8193

    static func isValidSerial(_ sn: String) -> Bool {
        let scalars = sn.unicodeScalars
        guard (4...32).contains(scalars.count) else { return false }
        return scalars.allSatisfy { scalar in
            (48...57).contains(scalar.value)
                || (65...90).contains(scalar.value)
                || scalar.value == 45
        }
    }

    static func challenge(from line: Data) throws -> String {
        guard line.count == 32,
              let text = String(data: line, encoding: .ascii),
              (try? DeviceHex.decode(text)) != nil
        else {
            throw WaterLANError.invalidChallenge
        }
        return text
    }

    static func requestLine(
        token: Data,
        sn: String,
        challenge: String,
        command: WaterLANCommand,
        requestId: String
    ) throws -> Data {
        var object = command.jsonObject
        object["requestId"] = requestId
        let plain: Data
        do {
            plain = try JSONSerialization.data(withJSONObject: object)
        } catch {
            throw WaterLANError.requestTooLarge
        }
        guard plain.count <= maxRequestBytes else {
            throw WaterLANError.requestTooLarge
        }
        let envelope: String
        do {
            envelope = try DeviceCipher.seal(
                keyHex: DeviceHex.encode(token),
                aad: "\(sn):\(challenge):lan-control",
                plaintext: plain
            )
        } catch {
            throw WaterLANError.invalidCredential
        }
        return Data(envelope.utf8)
    }

    static func state(
        from line: Data,
        token: Data,
        sn: String,
        challenge: String,
        requestId: String
    ) throws -> WaterLANState {
        let plain = try plaintext(
            from: line,
            token: token,
            sn: sn,
            challenge: challenge,
            requestId: requestId
        )
        return try state(fromPlaintext: plain)
    }

    static func plaintext(
        from line: Data,
        token: Data,
        sn: String,
        challenge: String,
        requestId: String
    ) throws -> Data {
        guard let raw = String(data: line, encoding: .utf8) else {
            throw WaterLANError.malformedResponse
        }
        let plain: Data
        do {
            plain = try DeviceCipher.open(
                keyHex: DeviceHex.encode(token),
                aad: "\(sn):\(challenge):lan-state",
                rawEnvelope: raw
            )
        } catch {
            throw WaterLANError.malformedResponse
        }
        guard let object = try? JSONSerialization.jsonObject(with: plain) as? [String: Any],
              object["v"] as? Int == 1,
              object["ack"] as? String == requestId
        else {
            throw WaterLANError.malformedResponse
        }
        if let error = object["error"] as? String, !error.isEmpty {
            throw WaterLANError.deviceRefused
        }
        return plain
    }

    static func state(fromPlaintext plain: Data) throws -> WaterLANState {
        let message: WireMessage
        do {
            message = try JSONDecoder().decode(WireMessage.self, from: plain)
        } catch {
            throw WaterLANError.malformedResponse
        }
        guard let wire = message.state,
              let state = WaterLANState(wire)
        else {
            throw WaterLANError.malformedResponse
        }
        return state
    }

    static func photoChunk(fromPlaintext plain: Data) throws -> WaterLANPhotoChunk {
        guard let object = try? JSONSerialization.jsonObject(with: plain) as? [String: Any],
              let photo = object["photo"] as? [String: Any],
              let format = photo["format"] as? String,
              let dataText = photo["data"] as? String,
              let encoding = photo["encoding"] as? String,
              dataText.count <= 2048,
              let id = integer(photo["id"], in: 0...0xFFFFFFFF),
              let uptime = integer(photo["uptime"], in: 0...0xFFFFFFFF),
              let index = integer(photo["index"], in: 0...0xFFFFFFFF),
              let total = integer(photo["total"], in: 1...0xFFFFFFFF),
              let width = integer(
                  photo["width"],
                  in: 1...WaterLANPhotoDecoder.maximumPixels
              ),
              let height = integer(
                  photo["height"],
                  in: 1...WaterLANPhotoDecoder.maximumPixels
              )
        else {
            throw WaterLANError.malformedResponse
        }

        let jpeg: Bool
        switch format {
        case "jpeg": jpeg = true
        case "rgb565-rle": jpeg = false
        default: throw WaterLANError.malformedResponse
        }
        let limit = jpeg
            ? WaterLANPhotoAssembler.maximumJPEGChunks
            : WaterLANPhotoAssembler.maximumRLEChunks
        guard index < total, total <= limit else {
            throw WaterLANError.malformedResponse
        }
        if jpeg {
            guard width == 640, height == 480, encoding == "base64" else {
                throw WaterLANError.malformedResponse
            }
        } else {
            guard width * height <= WaterLANPhotoDecoder.maximumPixels else {
                throw WaterLANError.malformedResponse
            }
        }
        guard encoding == "base64" || encoding == "hex" else {
            throw WaterLANError.malformedResponse
        }
        let bytes: Data
        if encoding == "base64" {
            guard dataText.count.isMultiple(of: 4),
                  dataText.range(
                      of: #"^[A-Za-z0-9+/]*={0,2}$"#,
                      options: .regularExpression
                  ) != nil,
                  let decoded = Data(base64Encoded: dataText)
            else {
                throw WaterLANError.malformedResponse
            }
            bytes = decoded
        } else {
            do {
                bytes = try DeviceHex.decode(dataText)
            } catch {
                throw WaterLANError.malformedResponse
            }
        }
        guard !bytes.isEmpty else {
            throw WaterLANError.malformedResponse
        }
        if jpeg, bytes.count > 1500 {
            throw WaterLANError.malformedResponse
        }
        return WaterLANPhotoChunk(
            id: id,
            uptime: uptime,
            width: width,
            height: height,
            index: index,
            total: total,
            isJPEG: jpeg,
            data: bytes
        )
    }

    static func photoList(fromPlaintext plain: Data) throws -> [WaterLANPhotoSummary] {
        guard let object = try? JSONSerialization.jsonObject(with: plain) as? [String: Any],
              let values = object["photos"] as? [Any]
        else {
            throw WaterLANError.malformedResponse
        }
        var result: [WaterLANPhotoSummary] = []
        for value in values.prefix(WaterLANPhotoAssembler.maximumListEntries) {
            guard let item = value as? [String: Any],
                  let id = integer(item["id"], in: 0...0xFFFFFFFF),
                  let uptime = integer(item["uptime"], in: 0...0xFFFFFFFF),
                  let bytes = integer(item["bytes"], in: 0...(1 << 20)),
                  let width = integer(
                      item["width"],
                      in: 1...WaterLANPhotoDecoder.maximumPixels
                  ),
                  let height = integer(
                      item["height"],
                      in: 1...WaterLANPhotoDecoder.maximumPixels
                  )
            else {
                continue
            }
            result.append(
                WaterLANPhotoSummary(
                    id: id,
                    uptime: uptime,
                    bytes: bytes,
                    width: width,
                    height: height
                )
            )
        }
        return result
    }

    private static func integer(_ value: Any?, in range: ClosedRange<Int>) -> Int? {
        guard let number = value as? NSNumber,
              CFGetTypeID(number) != CFBooleanGetTypeID(),
              !CFNumberIsFloatType(number)
        else {
            return nil
        }
        let result = number.intValue
        return range.contains(result) ? result : nil
    }
}
