import DeviceProtocol
import Foundation
import Testing
@testable import DeviceLAN

@Suite("Water LAN client")
@MainActor
struct WaterLANClientTests {
    private let token = Data(repeating: 0xAB, count: 32)
    private let sn = "WATER-0001"
    private let challenge = "00112233445566778899aabbccddeeff"
    private let requestId = "fixed-request"

    private func credential() throws -> DeviceCredential {
        try #require(DeviceCredential(ip: "192.168.1.20", token: token))
    }

    private func stateObject() -> [String: Any] {
        [
            "uptime": 123,
            "tankLow": true,
            "dirtyFull": false,
            "alarm": false,
            "pump": false,
            "flow": true,
            "draining": false,
            "drainOpen": false,
            "light": "blue",
        ]
    }

    private func makeClient(
        channel: FakeWaterLANChannel
    ) -> (WaterLANClient, FakeWaterLANFactory) {
        let factory = FakeWaterLANFactory(channel: channel)
        let client = WaterLANClient(
            factory: factory,
            timeout: 9,
            requestID: { [requestId] in requestId }
        )
        return (client, factory)
    }

    @Test("A status request completes a verified challenge-and-receipt exchange")
    func requestSuccess() async throws {
        let channel = FakeWaterLANChannel(
            token: token,
            sn: sn,
            challenge: challenge,
            state: stateObject()
        )
        let (client, factory) = makeClient(channel: channel)
        let state = try await client.request(
            credential: try credential(),
            sn: sn,
            command: .status
        )

        #expect(state.uptime == 123)
        #expect(state.tankLow)
        #expect(state.flow)
        #expect(state.light == "blue")
        #expect(factory.lastHost == "192.168.1.20")
        #expect(factory.lastPort == 42831)
        #expect(factory.lastTimeout == 9)
        #expect(factory.makeCount == 1)
        #expect(channel.readLimits == [33, 8193])
        #expect(channel.seenRequest?["action"] as? String == "status")
        #expect(channel.seenRequest?["requestId"] as? String == requestId)
        #expect(channel.closed)
    }

    @Test("Controls carry typed JSON values")
    func controlPayload() async throws {
        let channel = FakeWaterLANChannel(
            token: token,
            sn: sn,
            challenge: challenge,
            state: stateObject()
        )
        let (client, _) = makeClient(channel: channel)
        _ = try await client.request(
            credential: try credential(),
            sn: sn,
            command: .pump(seconds: 10)
        )
        #expect(channel.seenRequest?["action"] as? String == "pump")
        #expect((channel.seenRequest?["seconds"] as? NSNumber)?.intValue == 10)
    }

    @Test("Device refusal, invalid challenge, wrong ack and timeout are distinct")
    func errorMapping() async throws {
        let refusal = FakeWaterLANChannel(
            token: token,
            sn: sn,
            challenge: challenge,
            state: stateObject(),
            behavior: .deviceError
        )
        let (refusalClient, _) = makeClient(channel: refusal)
        await expectError(.deviceRefused) {
            _ = try await refusalClient.request(
                credential: try credential(),
                sn: sn,
                command: .status
            )
        }

        let badChallenge = FakeWaterLANChannel(
            token: token,
            sn: sn,
            challenge: "not-a-valid-challenge",
            state: stateObject()
        )
        let (badChallengeClient, _) = makeClient(channel: badChallenge)
        await expectError(.invalidChallenge) {
            _ = try await badChallengeClient.request(
                credential: try credential(),
                sn: sn,
                command: .status
            )
        }

        let wrongAck = FakeWaterLANChannel(
            token: token,
            sn: sn,
            challenge: challenge,
            state: stateObject(),
            behavior: .wrongAck
        )
        let (wrongAckClient, _) = makeClient(channel: wrongAck)
        await expectError(.malformedResponse) {
            _ = try await wrongAckClient.request(
                credential: try credential(),
                sn: sn,
                command: .status
            )
        }

        let timeout = FakeWaterLANChannel(
            token: token,
            sn: sn,
            challenge: challenge,
            state: stateObject(),
            behavior: .timedOut
        )
        let (timeoutClient, _) = makeClient(channel: timeout)
        await expectError(.timedOut) {
            _ = try await timeoutClient.request(
                credential: try credential(),
                sn: sn,
                command: .status
            )
        }
    }

    @Test("Invalid serial numbers fail before opening a connection")
    func rejectsSerialBeforeConnect() async throws {
        let channel = FakeWaterLANChannel(
            token: token,
            sn: sn,
            challenge: challenge,
            state: stateObject()
        )
        let (client, factory) = makeClient(channel: channel)
        await expectError(.invalidCredential) {
            _ = try await client.request(
                credential: try credential(),
                sn: "bad serial",
                command: .status
            )
        }
        #expect(factory.makeCount == 0)
    }

    private func expectError(
        _ expected: WaterLANError,
        _ operation: () async throws -> Void
    ) async {
        do {
            try await operation()
            Issue.record("Expected \(expected)")
        } catch let error as WaterLANError {
            #expect(error == expected)
        } catch {
            Issue.record("Unexpected error: \(error)")
        }
    }
}

private final class FakeWaterLANFactory: WaterLANChannelFactory, @unchecked Sendable {
    let channel: FakeWaterLANChannel
    private(set) var makeCount = 0
    private(set) var lastHost: String?
    private(set) var lastPort: UInt16?
    private(set) var lastTimeout: TimeInterval?

    init(channel: FakeWaterLANChannel) {
        self.channel = channel
    }

    func makeChannel(
        host: String,
        port: UInt16,
        timeout: TimeInterval
    ) async throws -> any WaterLANChannel {
        makeCount += 1
        lastHost = host
        lastPort = port
        lastTimeout = timeout
        return channel
    }
}

private final class FakeWaterLANChannel: WaterLANChannel, @unchecked Sendable {
    enum Behavior: Equatable {
        case normal
        case deviceError
        case wrongAck
        case timedOut
    }

    let token: Data
    let sn: String
    let challenge: String
    let state: [String: Any]
    let behavior: Behavior

    private(set) var readLimits: [Int] = []
    private(set) var seenRequest: [String: Any]?
    private(set) var closed = false
    private var reads = 0
    private var responseLine: Data?

    init(
        token: Data,
        sn: String,
        challenge: String,
        state: [String: Any],
        behavior: Behavior = .normal
    ) {
        self.token = token
        self.sn = sn
        self.challenge = challenge
        self.state = state
        self.behavior = behavior
    }

    func readLine(limit: Int) async throws -> Data {
        if behavior == .timedOut { throw WaterLANError.timedOut }
        readLimits.append(limit)
        reads += 1
        if reads == 1 { return Data(challenge.utf8) }
        guard let responseLine else { throw WaterLANError.unreachable }
        return responseLine
    }

    func writeLine(_ line: Data) async throws {
        let plain = try DeviceCipher.open(
            keyHex: DeviceHex.encode(token),
            aad: "\(sn):\(challenge):lan-control",
            rawEnvelope: String(decoding: line, as: UTF8.self)
        )
        guard let request = try JSONSerialization.jsonObject(with: plain) as? [String: Any]
        else {
            throw WaterLANError.unreachable
        }
        seenRequest = request
        let ack = behavior == .wrongAck
            ? "other-request"
            : (request["requestId"] as? String ?? "")
        var message: [String: Any] = ["v": 1, "ack": ack]
        if behavior == .deviceError {
            message["error"] = "BUSY"
        } else {
            message["state"] = state
        }
        let messageData = try JSONSerialization.data(withJSONObject: message)
        let sealed = try DeviceCipher.seal(
            keyHex: DeviceHex.encode(token),
            aad: "\(sn):\(challenge):lan-state",
            plaintext: messageData
        )
        responseLine = Data(sealed.utf8)
    }

    func close() {
        closed = true
    }
}
