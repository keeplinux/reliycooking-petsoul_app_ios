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
        board: String? = nil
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
    }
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
}

struct WireMessage: Decodable {
    let v: Int
    let ack: String?
    let state: WireState?
    let error: String?
}
