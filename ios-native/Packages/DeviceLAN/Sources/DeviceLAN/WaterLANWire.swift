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
        let message: WireMessage
        do {
            message = try JSONDecoder().decode(WireMessage.self, from: plain)
        } catch {
            throw WaterLANError.malformedResponse
        }
        guard message.v == 1, message.ack == requestId else {
            throw WaterLANError.malformedResponse
        }
        if let error = message.error, !error.isEmpty {
            throw WaterLANError.deviceRefused
        }
        guard let wire = message.state,
              let state = WaterLANState(wire)
        else {
            throw WaterLANError.malformedResponse
        }
        return state
    }
}
