import Foundation
import Testing
@testable import DeviceLAN

@Suite("Water control model")
@MainActor
struct WaterControlModelTests {
    private let token = Data(repeating: 0xAB, count: 32)
    private let sn = "WATER-0001"

    private var credential: DeviceCredential {
        DeviceCredential(ip: "192.168.1.20", token: token)!
    }

    private func state(
        uptime: Int = 42,
        tankLow: Bool = false,
        pump: Bool = false,
        flow: Bool = false,
        drainOpen: Bool = false,
        exchange: String? = nil,
        light: String = "auto",
        board: String? = nil
    ) throws -> WaterLANState {
        var object: [String: Any] = [
            "uptime": uptime,
            "tankLow": tankLow,
            "dirtyFull": false,
            "alarm": false,
            "pump": pump,
            "flow": flow,
            "draining": false,
            "drainOpen": drainOpen,
            "light": light,
        ]
        if let exchange { object["exchange"] = exchange }
        if let board { object["board"] = board }
        let data = try JSONSerialization.data(withJSONObject: object)
        let wire = try JSONDecoder().decode(WireState.self, from: data)
        return try #require(WaterLANState(wire))
    }

    private func waitUntil(
        timeout: TimeInterval = 1.5,
        _ condition: @MainActor () -> Bool
    ) async -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if condition() { return true }
            try? await Task.sleep(for: .milliseconds(5))
        }
        return condition()
    }

    @Test("Start loads status, polls, and pause stops new polling")
    func startsPollsAndPauses() async throws {
        let fake = FakeWaterLANRequester(defaultState: try state())
        let model = WaterControlModel(
            sn: sn,
            credential: credential,
            requester: fake,
            pollInterval: .milliseconds(20)
        )
        defer { model.pause() }

        model.start()
        #expect(await waitUntil { model.state != nil })
        #expect(model.lastUpdated != nil)
        #expect(fake.calls.first == .status)
        #expect(await waitUntil(timeout: 0.5) { fake.calls.count >= 2 })

        model.pause()
        try? await Task.sleep(for: .milliseconds(30))
        let stoppedAt = fake.calls.count
        try? await Task.sleep(for: .milliseconds(120))
        #expect(fake.calls.count == stoppedAt)
    }

    @Test("Status polls and controls never overlap")
    func serialQueue() async throws {
        let fake = FakeWaterLANRequester(defaultState: try state())
        fake.delay = .milliseconds(20)
        let model = WaterControlModel(
            sn: sn,
            credential: credential,
            requester: fake,
            pollInterval: .milliseconds(2)
        )
        defer { model.pause() }

        model.start()
        #expect(await waitUntil { model.state != nil })
        #expect(await waitUntil(timeout: 0.5) { fake.active > 0 })
        model.send(.flow(on: true))
        #expect(model.isSending)
        #expect(await waitUntil { !model.isSending })
        #expect(fake.calls.contains(.flow(on: true)))
        #expect(fake.maxActive == 1)
        #expect(model.lastError == nil)
    }

    @Test("A fatal receipt failure disables controls until retry succeeds")
    func fatalFailureAndRetry() async throws {
        let fake = FakeWaterLANRequester(defaultState: try state())
        fake.responses = [.failure(.unreachable)]
        let model = WaterControlModel(
            sn: sn,
            credential: credential,
            requester: fake,
            pollInterval: .milliseconds(20)
        )
        defer { model.pause() }

        model.start()
        #expect(await waitUntil { model.needsRetry })
        #expect(model.lastError == .unreachable)
        #expect(model.state == nil)
        #expect(!model.canControl)

        let stoppedAt = fake.calls.count
        try? await Task.sleep(for: .milliseconds(100))
        #expect(fake.calls.count == stoppedAt)
        model.send(.pump(seconds: 10))
        #expect(!model.isSending)
        #expect(fake.calls.count == stoppedAt)

        model.retry()
        #expect(await waitUntil { model.state != nil })
        #expect(!model.needsRetry)
        #expect(model.lastError == nil)
        #expect(model.canControl)
    }

    @Test("A device refusal keeps status available and a later control succeeds")
    func deviceRefusalDoesNotRequireReconnect() async throws {
        let fake = FakeWaterLANRequester(defaultState: try state())
        let model = WaterControlModel(
            sn: sn,
            credential: credential,
            requester: fake,
            pollInterval: .seconds(30)
        )
        defer { model.pause() }

        model.start()
        #expect(await waitUntil { model.state != nil })
        fake.responses = [.failure(.deviceRefused)]
        model.send(.light(mode: "blue"))
        #expect(await waitUntil { model.lastError == .deviceRefused })
        #expect(!model.needsRetry)
        #expect(model.state?.uptime == 42)
        #expect(!model.isSending)
        #expect(model.canControl)

        fake.responses = [.success(try state(uptime: 99, pump: true))]
        model.send(.pump(seconds: 10))
        #expect(await waitUntil { model.state?.uptime == 99 })
        #expect(model.lastError == nil)
        #expect(model.state?.pump == true)
    }

    @Test("Pausing for an upgrade waits for the request already in flight")
    func pauseForUpgradeWaits() async throws {
        let fake = FakeWaterLANRequester(defaultState: try state())
        fake.delay = .milliseconds(80)
        let model = WaterControlModel(
            sn: sn,
            credential: credential,
            requester: fake,
            pollInterval: .milliseconds(5)
        )
        defer { model.pause() }

        model.start()
        #expect(await waitUntil { fake.active > 0 })
        let callsAtPause = fake.calls.count
        await model.pauseForUpgrade()
        #expect(fake.active == 0)
        #expect(fake.calls.count == callsAtPause)
        try? await Task.sleep(for: .milliseconds(40))
        #expect(fake.calls.count == callsAtPause)
    }

    @Test("Control receipts preserve omitted counters and hourly intake")
    func metricContinuity() async throws {
        let hourly = Array(repeating: 12, count: 24)
        let counters = WaterLANCounters(pumpRuns: 7, pumpSeconds: 70)
        let first = WaterLANState(
            uptime: 10,
            tankLow: false,
            dirtyFull: false,
            alarm: false,
            pump: false,
            flow: false,
            draining: false,
            drainOpen: false,
            intake: WaterLANIntake(
                todayMl: 100,
                totalMl: 4000,
                drinks: 2,
                sinceDrinkSec: 30,
                hourly: hourly
            ),
            counters: counters
        )
        let second = WaterLANState(
            uptime: 20,
            tankLow: false,
            dirtyFull: false,
            alarm: false,
            pump: false,
            flow: false,
            draining: false,
            drainOpen: false,
            intake: WaterLANIntake(
                todayMl: 111,
                totalMl: 4111,
                drinks: 3,
                sinceDrinkSec: 5
            )
        )
        let fake = FakeWaterLANRequester(defaultState: second)
        fake.responses = [.success(first), .success(second)]
        let model = WaterControlModel(
            sn: sn,
            credential: credential,
            requester: fake,
            pollInterval: .seconds(30)
        )
        defer { model.pause() }

        model.start()
        #expect(await waitUntil { model.state?.uptime == 10 })
        #expect(model.state?.counters == counters)

        model.send(.status)
        #expect(await waitUntil { model.state?.uptime == 20 })
        #expect(model.state?.counters == counters)
        #expect(model.state?.intake?.hourly == hourly)
    }
}

@MainActor
private final class FakeWaterLANRequester: WaterLANRequesting {
    var responses: [Result<WaterLANState, WaterLANError>] = []
    var defaultState: WaterLANState
    var delay: Duration = .zero
    private(set) var calls: [WaterLANCommand] = []
    private(set) var active = 0
    private(set) var maxActive = 0

    init(defaultState: WaterLANState) {
        self.defaultState = defaultState
    }

    func request(
        credential: DeviceCredential,
        sn: String,
        command: WaterLANCommand
    ) async throws -> WaterLANState {
        active += 1
        maxActive = max(maxActive, active)
        calls.append(command)
        defer { active -= 1 }
        if delay != .zero {
            try await Task.sleep(for: delay)
        }
        guard !responses.isEmpty else { return defaultState }
        return try responses.removeFirst().get()
    }
}
