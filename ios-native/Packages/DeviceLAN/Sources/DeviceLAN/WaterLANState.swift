import Foundation

/// The fields that both old and current firmware send in a control receipt.
/// Additional capability fields here are optional because older devices omit
/// them; the required booleans are exactly the Web client's validation set.
public struct WaterLANState: Equatable, Sendable {
    public let uptime: Int
    public let tankLow: Bool
    public let dirtyFull: Bool
    public let alarm: Bool
    public let pump: Bool
    public let flow: Bool
    public let draining: Bool
    public let drainOpen: Bool
    public let light: String?
    public let lightOverride: String?
    public let wifi: String?
    public let exchange: String?
    public let simulated: Bool?
    public let board: String?
    public let ota: WaterLANOTAStatus?

    public init(
        uptime: Int,
        tankLow: Bool,
        dirtyFull: Bool,
        alarm: Bool,
        pump: Bool,
        flow: Bool,
        draining: Bool,
        drainOpen: Bool,
        light: String? = nil,
        lightOverride: String? = nil,
        wifi: String? = nil,
        exchange: String? = nil,
        simulated: Bool? = nil,
        board: String? = nil,
        ota: WaterLANOTAStatus? = nil
    ) {
        self.uptime = uptime
        self.tankLow = tankLow
        self.dirtyFull = dirtyFull
        self.alarm = alarm
        self.pump = pump
        self.flow = flow
        self.draining = draining
        self.drainOpen = drainOpen
        self.light = light
        self.lightOverride = lightOverride
        self.wifi = wifi
        self.exchange = exchange
        self.simulated = simulated
        self.board = board
        self.ota = ota
    }

    init?(_ wire: WireState) {
        guard wire.uptime >= 0 else { return nil }
        uptime = wire.uptime
        tankLow = wire.tankLow
        dirtyFull = wire.dirtyFull
        alarm = wire.alarm
        pump = wire.pump
        flow = wire.flow
        draining = wire.draining
        drainOpen = wire.drainOpen
        light = wire.light
        lightOverride = wire.lightOverride
        wifi = wire.wifi
        exchange = wire.exchange
        simulated = wire.simulated
        board = wire.board
        if let ota = wire.ota,
           let board = ota.board,
           board == "water-s3-16-v1",
           let build = ota.build,
           (1...2_147_483_647).contains(build),
           let ready = ota.ready,
           let confirmed = ota.confirmed
        {
            self.ota = WaterLANOTAStatus(
                board: board,
                build: build,
                ready: ready,
                confirmed: confirmed
            )
        } else {
            ota = nil
        }
    }
}

public struct WaterLANOTAStatus: Equatable, Sendable {
    public let board: String
    public let build: Int
    public let ready: Bool
    public let confirmed: Bool

    public init(board: String, build: Int, ready: Bool, confirmed: Bool) {
        self.board = board
        self.build = build
        self.ready = ready
        self.confirmed = confirmed
    }
}

struct WireOTA: Decodable {
    let board: String?
    let build: Int?
    let ready: Bool?
    let confirmed: Bool?
}

struct WireState: Decodable {
    let uptime: Int
    let tankLow: Bool
    let dirtyFull: Bool
    let alarm: Bool
    let pump: Bool
    let flow: Bool
    let draining: Bool
    let drainOpen: Bool
    let light: String?
    let lightOverride: String?
    let wifi: String?
    let exchange: String?
    let simulated: Bool?
    let board: String?
    let ota: WireOTA?
}

struct WireMessage: Decodable {
    let v: Int
    let ack: String?
    let state: WireState?
    let error: String?
}
