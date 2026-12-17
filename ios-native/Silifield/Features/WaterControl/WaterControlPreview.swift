#if DEBUG
import DeviceLAN
import Foundation

/// Local-only data for the `-lan-preview` UI walkthrough. This requester never
/// opens a socket and must never be used as evidence of a device connection.
@MainActor
final class PreviewWaterLANRequester: WaterLANRequesting {
    private var uptime = 128
    private var tankLow = false
    private var dirtyFull = false
    private var alarm = false
    private var pump = false
    private var pumpRemaining = 0
    private var flow = true
    private var drainOpen = false
    private var light = "blue"
    private var lightOverride: String? = "blue"
    private var exchange: String?
    private var exchangeRemaining = 0
    private var fillSeconds = 20
    private var simulated = true

    func request(
        credential: DeviceCredential,
        sn: String,
        command: WaterLANCommand
    ) async throws -> WaterLANState {
        try? await Task.sleep(for: .milliseconds(45))
        tick()

        switch command {
        case .status:
            break
        case let .light(mode):
            lightOverride = mode
            light = mode == "auto" ? "auto" : mode
        case let .pump(seconds):
            pump = true
            pumpRemaining = seconds ?? 10
        case let .flow(on):
            flow = on
        case let .drain(open):
            drainOpen = open
        case let .exchange(drainSeconds, fillSeconds):
            exchange = "draining"
            exchangeRemaining = drainSeconds ?? 60
            self.fillSeconds = fillSeconds ?? 20
            drainOpen = true
        case let .simulation(on):
            simulated = on
        }

        return WaterLANState(
            uptime: uptime,
            tankLow: tankLow,
            dirtyFull: dirtyFull,
            alarm: alarm,
            pump: pump,
            flow: flow,
            draining: drainOpen,
            drainOpen: drainOpen,
            light: light,
            lightOverride: lightOverride,
            wifi: credential.ip,
            exchange: exchange,
            simulated: simulated,
            board: nil,
            sensors: WaterLANSensors(
                tankLevel: 68.5,
                dirtyLevel: 22,
                flowRate: 320.5,
                simulated: true
            ),
            intake: WaterLANIntake(
                todayMl: 395,
                totalMl: 5800,
                drinks: 5,
                sinceDrinkSec: 126,
                hourly: [
                    0, 0, 0, 0, 0, 5, 30, 55, 20, 0, 0, 10,
                    60, 40, 0, 0, 0, 0, 15, 35, 70, 45, 10, 0,
                ]
            ),
            counters: WaterLANCounters(
                pumpRuns: 6,
                pumpSeconds: 60,
                drainRuns: 2,
                drainSeconds: 120,
                flowSeconds: 1260,
                exchanges: 1
            )
        )
    }

    private func tick() {
        uptime += 2

        if pumpRemaining > 0 {
            pumpRemaining -= 2
            if pumpRemaining <= 0 {
                pumpRemaining = 0
                pump = false
            }
        }

        guard exchange != nil else { return }
        exchangeRemaining -= 2
        guard exchangeRemaining <= 0 else { return }
        if exchange == "draining" {
            exchange = "filling"
            drainOpen = false
            pump = true
            pumpRemaining = fillSeconds
            exchangeRemaining = fillSeconds
        } else {
            exchange = nil
            exchangeRemaining = 0
            pump = false
            pumpRemaining = 0
        }
    }
}
#endif
