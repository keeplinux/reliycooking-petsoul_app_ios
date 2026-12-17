import DeviceProtocol
import Foundation
import Testing
@testable import DeviceLAN

@Suite("Water LAN wire protocol")
struct WaterLANWireTests {
    private let token = Data(repeating: 0xAB, count: 32)
    private let sn = "WATER-0001"
    private let challenge = "00112233445566778899aabbccddeeff"
    private let requestId = "request-id"

    private func stateObject() -> [String: Any] {
        [
            "uptime": 42,
            "tankLow": false,
            "dirtyFull": true,
            "alarm": false,
            "pump": true,
            "flow": false,
            "draining": false,
            "drainOpen": false,
            "light": "amber",
            "wifi": "Home",
            "simulated": true,
        ]
    }

    private func sealedResponse(_ object: [String: Any]) throws -> Data {
        let plain = try JSONSerialization.data(withJSONObject: object)
        let envelope = try DeviceCipher.seal(
            keyHex: DeviceHex.encode(token),
            aad: "\(sn):\(challenge):lan-state",
            plaintext: plain
        )
        return Data(envelope.utf8)
    }

    @Test("Challenges must be exactly 32 hexadecimal ASCII characters")
    func challengeValidation() throws {
        #expect(try WaterLANWire.challenge(from: Data(challenge.utf8)) == challenge)
        for invalid in [
            Data("short".utf8),
            Data(String(repeating: "z", count: 32).utf8),
            Data((String(repeating: "a", count: 31) + "\n").utf8),
        ] {
            #expect(throws: WaterLANError.invalidChallenge) {
                try WaterLANWire.challenge(from: invalid)
            }
        }
    }

    @Test("Commands are sealed with the control AAD and expected JSON fields")
    func requestSealing() throws {
        let commands: [(WaterLANCommand, String, [String: Any])] = [
            (.status, "status", [:]),
            (.light(mode: "blue"), "light", ["mode": "blue"]),
            (.pump(seconds: 10), "pump", ["seconds": 10]),
            (.flow(on: true), "flow", ["on": true]),
            (.drain(open: false), "drain", ["open": false]),
            (.exchange(drainSeconds: 60, fillSeconds: 20), "exchange", ["drainSeconds": 60, "fillSeconds": 20]),
            (.simulation(on: true), "sim", ["on": true]),
        ]

        for (command, action, extra) in commands {
            let line = try WaterLANWire.requestLine(
                token: token,
                sn: sn,
                challenge: challenge,
                command: command,
                requestId: requestId
            )
            let plain = try DeviceCipher.open(
                keyHex: DeviceHex.encode(token),
                aad: "\(sn):\(challenge):lan-control",
                rawEnvelope: String(decoding: line, as: UTF8.self)
            )
            let object = try #require(
                JSONSerialization.jsonObject(with: plain) as? [String: Any]
            )
            #expect(object["action"] as? String == action)
            #expect(object["requestId"] as? String == requestId)
            for (key, value) in extra {
                if let string = value as? String {
                    #expect(object[key] as? String == string)
                } else if let boolean = value as? Bool {
                    #expect((object[key] as? NSNumber)?.boolValue == boolean)
                } else if let number = value as? Int {
                    #expect((object[key] as? NSNumber)?.intValue == number)
                }
            }
        }
    }

    @Test("Oversized commands are rejected before sealing")
    func oversizedRequest() {
        #expect(
            throws: WaterLANError.requestTooLarge
        ) {
            try WaterLANWire.requestLine(
                token: token,
                sn: sn,
                challenge: challenge,
                command: .light(mode: String(repeating: "a", count: 600)),
                requestId: requestId
            )
        }
    }

    @Test("A valid receipt yields typed state and is bound to ack and AAD")
    func receiptValidation() throws {
        let response = try sealedResponse([
            "v": 1,
            "ack": requestId,
            "state": stateObject(),
        ])
        let state = try WaterLANWire.state(
            from: response,
            token: token,
            sn: sn,
            challenge: challenge,
            requestId: requestId
        )
        #expect(state.uptime == 42)
        #expect(state.pump)
        #expect(state.dirtyFull)
        #expect(!state.flow)
        #expect(state.light == "amber")
        #expect(state.simulated == true)

        #expect(throws: WaterLANError.malformedResponse) {
            try WaterLANWire.state(
                from: response,
                token: token,
                sn: sn,
                challenge: challenge,
                requestId: "other-request"
            )
        }
        #expect(throws: WaterLANError.malformedResponse) {
            try WaterLANWire.state(
                from: response,
                token: Data(repeating: 0xCD, count: 32),
                sn: sn,
                challenge: challenge,
                requestId: requestId
            )
        }
    }

    @Test("Device refusals and invalid states are rejected")
    func refusalAndInvalidState() throws {
        let refusal = try sealedResponse([
            "v": 1,
            "ack": requestId,
            "error": "BUSY",
        ])
        #expect(throws: WaterLANError.deviceRefused) {
            try WaterLANWire.state(
                from: refusal,
                token: token,
                sn: sn,
                challenge: challenge,
                requestId: requestId
            )
        }

        let missingField = stateObject().filter { $0.key != "pump" }
        let invalid = try sealedResponse([
            "v": 1,
            "ack": requestId,
            "state": missingField,
        ])
        #expect(throws: WaterLANError.malformedResponse) {
            try WaterLANWire.state(
                from: invalid,
                token: token,
                sn: sn,
                challenge: challenge,
                requestId: requestId
            )
        }
    }

    @Test("Valid OTA capability is kept and invalid capability fields are dropped")
    func otaCapability() throws {
        var stateObject = stateObject()
        stateObject["ota"] = [
            "board": "water-s3-16-v1",
            "build": 17,
            "ready": true,
            "confirmed": false,
        ]
        let response = try sealedResponse(["v": 1, "ack": requestId, "state": stateObject])
        let state = try WaterLANWire.state(
            from: response,
            token: token,
            sn: sn,
            challenge: challenge,
            requestId: requestId
        )
        #expect(
            state.ota == WaterLANOTAStatus(
                board: "water-s3-16-v1",
                build: 17,
                ready: true,
                confirmed: false
            )
        )

        stateObject["ota"] = [
            "board": "water-s3-16-v1",
            "build": 0,
            "ready": true,
            "confirmed": false,
        ]
        let invalidBuild = try sealedResponse([
            "v": 1,
            "ack": requestId,
            "state": stateObject,
        ])
        let stateWithInvalidOta = try WaterLANWire.state(
            from: invalidBuild,
            token: token,
            sn: sn,
            challenge: challenge,
            requestId: requestId
        )
        #expect(stateWithInvalidOta.ota == nil)
        #expect(stateWithInvalidOta.uptime == 42)
    }

    @Test("Sensors, intake and counters are parsed with firmware range limits")
    func sensorData() throws {
        var object = stateObject()
        object["sensors"] = [
            "tankLevel": 67.5,
            "dirtyLevel": 12,
            "flowRate": 320.5,
            "simulated": true,
        ]
        object["intake"] = [
            "todayMl": 240,
            "totalMl": 5000,
            "drinks": 3,
            "sinceDrinkSec": 120,
            "hourly": Array(repeating: 12.0, count: 24),
        ]
        object["counters"] = [
            "pumpRuns": 10,
            "pumpSeconds": 601,
            "drainRuns": 2,
            "drainSeconds": 120,
            "flowSeconds": 900,
            "exchanges": 1,
        ]
        object["photos"] = true
        let response = try sealedResponse(["v": 1, "ack": requestId, "state": object])
        let state = try WaterLANWire.state(
            from: response,
            token: token,
            sn: sn,
            challenge: challenge,
            requestId: requestId
        )
        #expect(state.sensors?.tankLevel == 67.5)
        #expect(state.sensors?.dirtyLevel == 12)
        #expect(state.sensors?.flowRate == 320.5)
        #expect(state.sensors?.simulated == true)
        #expect(state.intake?.todayMl == 240)
        #expect(state.intake?.totalMl == 5000)
        #expect(state.intake?.hourly == Array(repeating: 12, count: 24))
        #expect(state.counters?.pumpRuns == 10)
        #expect(state.counters?.drainSeconds == 120)
        #expect(state.counters?.exchanges == 1)
        #expect(state.photos == true)

        object["sensors"] = [
            "tankLevel": 101,
            "dirtyLevel": 12,
            "flowRate": 320,
        ]
        object["intake"] = "not-an-object"
        let invalidSensors = try sealedResponse(["v": 1, "ack": requestId, "state": object])
        let state2 = try WaterLANWire.state(
            from: invalidSensors,
            token: token,
            sn: sn,
            challenge: challenge,
            requestId: requestId
        )
        #expect(state2.sensors == nil)
        #expect(state2.intake == nil)
        #expect(state2.uptime == 42)
    }

    @Test("Partial hourly series is dropped while counters carry forward")
    func continuity() throws {
        var previousObject = stateObject()
        previousObject["counters"] = ["pumpRuns": 4, "pumpSeconds": 123]
        previousObject["intake"] = [
            "todayMl": 100,
            "totalMl": 4000,
            "drinks": 2,
            "sinceDrinkSec": 30,
            "hourly": Array(repeating: 8.0, count: 24),
        ]
        let previousResponse = try sealedResponse([
            "v": 1,
            "ack": requestId,
            "state": previousObject,
        ])
        let previous = try WaterLANWire.state(
            from: previousResponse,
            token: token,
            sn: sn,
            challenge: challenge,
            requestId: requestId
        )

        var nextObject = stateObject()
        nextObject["intake"] = [
            "todayMl": 111,
            "totalMl": 4111,
            "drinks": 3,
            "sinceDrinkSec": 5,
            "hourly": Array(repeating: 8.0, count: 23),
        ]
        let nextResponse = try sealedResponse([
            "v": 1,
            "ack": requestId,
            "state": nextObject,
        ])
        let next = try WaterLANWire.state(
            from: nextResponse,
            token: token,
            sn: sn,
            challenge: challenge,
            requestId: requestId
        )
        #expect(next.intake?.hourly == nil)
        let merged = next.mergingContinuity(from: previous)
        #expect(merged.counters?.pumpRuns == 4)
        #expect(merged.counters?.pumpSeconds == 123)
        #expect(merged.intake?.hourly == Array(repeating: 8, count: 24))
        #expect(merged.intake?.todayMl == 111)
    }
}
