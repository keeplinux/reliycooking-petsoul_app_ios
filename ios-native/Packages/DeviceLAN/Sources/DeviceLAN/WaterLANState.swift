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
