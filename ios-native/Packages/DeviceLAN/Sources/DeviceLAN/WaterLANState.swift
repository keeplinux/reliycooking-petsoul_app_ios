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
    public let sensors: WaterLANSensors?
    public let intake: WaterLANIntake?
    public let counters: WaterLANCounters?
    public let photos: Bool?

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
        ota: WaterLANOTAStatus? = nil,
        sensors: WaterLANSensors? = nil,
        intake: WaterLANIntake? = nil,
        counters: WaterLANCounters? = nil,
        photos: Bool? = nil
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
        self.sensors = sensors
        self.intake = intake
        self.counters = counters
        self.photos = photos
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
           WaterOTAPackage.supportedBoards.contains(board),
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
        if let raw = wire.sensors?.value, let parsed = WaterLANSensors(raw) {
            sensors = parsed
        } else {
            sensors = nil
        }
        if let raw = wire.intake?.value, let parsed = WaterLANIntake(raw) {
            intake = parsed
        } else {
            intake = nil
        }
        if let raw = wire.counters?.value {
            let parsed = WaterLANCounters(raw)
            counters = parsed.isEmpty ? nil : parsed
        } else {
            counters = nil
        }
        photos = wire.photos
    }

    public static func decodeJSON(_ data: Data) -> WaterLANState? {
        guard let wire = try? JSONDecoder().decode(WireState.self, from: data) else {
            return nil
        }
        return WaterLANState(wire)
    }

    /// Firmware only includes counters occasionally and omits the hourly
    /// intake series unless counts changed. Preserve those across receipts.
    func mergingContinuity(from previous: WaterLANState?) -> WaterLANState {
        guard let previous else { return self }
        let resolvedCounters = counters ?? previous.counters
        var resolvedIntake = intake
        if let current = intake, current.hourly == nil {
            resolvedIntake = current.replacingHourly(previous.intake?.hourly)
        }
        return WaterLANState(
            uptime: uptime,
            tankLow: tankLow,
            dirtyFull: dirtyFull,
            alarm: alarm,
            pump: pump,
            flow: flow,
            draining: draining,
            drainOpen: drainOpen,
            light: light,
            lightOverride: lightOverride,
            wifi: wifi,
            exchange: exchange,
            simulated: simulated,
            board: board,
            ota: ota,
            sensors: sensors,
            intake: resolvedIntake,
            counters: resolvedCounters,
            photos: photos
        )
    }
}

public struct WaterLANSensors: Equatable, Sendable {
    public let tankLevel: Double
    public let dirtyLevel: Double
    public let flowRate: Double
    public let simulated: Bool

    public init(
        tankLevel: Double,
        dirtyLevel: Double,
        flowRate: Double,
        simulated: Bool
    ) {
        self.tankLevel = tankLevel
        self.dirtyLevel = dirtyLevel
        self.flowRate = flowRate
        self.simulated = simulated
    }

    init?(_ wire: WireSensors) {
        guard let tankLevel = wire.tankLevel,
              let dirtyLevel = wire.dirtyLevel,
              let flowRate = wire.flowRate,
              tankLevel.isFinite, dirtyLevel.isFinite, flowRate.isFinite,
              (0...100).contains(tankLevel),
              (0...100).contains(dirtyLevel),
              (0...10_000).contains(flowRate)
        else {
            return nil
        }
        self.tankLevel = tankLevel
        self.dirtyLevel = dirtyLevel
        self.flowRate = flowRate
        simulated = wire.simulated ?? false
    }
}

public struct WaterLANIntake: Equatable, Sendable {
    public let todayMl: Int
    public let totalMl: Int
    public let drinks: Int
    public let sinceDrinkSec: Int
    public let hourly: [Int]?

    public init(
        todayMl: Int,
        totalMl: Int,
        drinks: Int,
        sinceDrinkSec: Int,
        hourly: [Int]? = nil
    ) {
        self.todayMl = todayMl
        self.totalMl = totalMl
        self.drinks = drinks
        self.sinceDrinkSec = sinceDrinkSec
        self.hourly = hourly
    }

    init?(_ wire: WireIntake) {
        guard let todayMl = wire.todayMl,
              let totalMl = wire.totalMl,
              let drinks = wire.drinks,
              let sinceDrinkSec = wire.sinceDrinkSec,
              (0...10_000_000).contains(todayMl),
              (0...1_000_000_000).contains(totalMl),
              (0...10_000_000).contains(drinks),
              (0...10_000_000).contains(sinceDrinkSec)
        else {
            return nil
        }
        self.todayMl = todayMl
        self.totalMl = totalMl
        self.drinks = drinks
        self.sinceDrinkSec = sinceDrinkSec
        if let hourly = wire.hourly,
           hourly.count == 24,
           hourly.allSatisfy({
               $0.isFinite && (0...1_000_000).contains($0)
           })
        {
            self.hourly = hourly.map { Int($0.rounded()) }
        } else {
            self.hourly = nil
        }
    }

    func replacingHourly(_ hourly: [Int]?) -> WaterLANIntake {
        WaterLANIntake(
            todayMl: todayMl,
            totalMl: totalMl,
            drinks: drinks,
            sinceDrinkSec: sinceDrinkSec,
            hourly: hourly
        )
    }
}

public struct WaterLANCounters: Equatable, Sendable {
    public let pumpRuns: Int?
    public let pumpSeconds: Int?
    public let drainRuns: Int?
    public let drainSeconds: Int?
    public let flowSeconds: Int?
    public let exchanges: Int?

    public init(
        pumpRuns: Int? = nil,
        pumpSeconds: Int? = nil,
        drainRuns: Int? = nil,
        drainSeconds: Int? = nil,
        flowSeconds: Int? = nil,
        exchanges: Int? = nil
    ) {
        self.pumpRuns = pumpRuns
        self.pumpSeconds = pumpSeconds
        self.drainRuns = drainRuns
        self.drainSeconds = drainSeconds
        self.flowSeconds = flowSeconds
        self.exchanges = exchanges
    }

    init(_ wire: WireCounters) {
        pumpRuns = wire.pumpRuns
        pumpSeconds = wire.pumpSeconds
        drainRuns = wire.drainRuns
        drainSeconds = wire.drainSeconds
        flowSeconds = wire.flowSeconds
        exchanges = wire.exchanges
    }

    var isEmpty: Bool {
        pumpRuns == nil
            && pumpSeconds == nil
            && drainRuns == nil
            && drainSeconds == nil
            && flowSeconds == nil
            && exchanges == nil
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

struct Lenient<Value: Decodable>: Decodable {
    let value: Value?

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        value = try? container.decode(Value.self)
    }
}

struct WireSensors: Decodable {
    let tankLevel: Double?
    let dirtyLevel: Double?
    let flowRate: Double?
    let simulated: Bool?

    private enum CodingKeys: String, CodingKey {
        case tankLevel, dirtyLevel, flowRate, simulated
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        tankLevel = try? container.decode(Double.self, forKey: .tankLevel)
        dirtyLevel = try? container.decode(Double.self, forKey: .dirtyLevel)
        flowRate = try? container.decode(Double.self, forKey: .flowRate)
        simulated = try? container.decode(Bool.self, forKey: .simulated)
    }
}

struct WireIntake: Decodable {
    let todayMl: Int?
    let totalMl: Int?
    let drinks: Int?
    let sinceDrinkSec: Int?
    let hourly: [Double]?

    private enum CodingKeys: String, CodingKey {
        case todayMl, totalMl, drinks, sinceDrinkSec, hourly
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        todayMl = try? container.decode(Int.self, forKey: .todayMl)
        totalMl = try? container.decode(Int.self, forKey: .totalMl)
        drinks = try? container.decode(Int.self, forKey: .drinks)
        sinceDrinkSec = try? container.decode(Int.self, forKey: .sinceDrinkSec)
        hourly = try? container.decode([Double].self, forKey: .hourly)
    }
}

struct WireCounters: Decodable {
    let pumpRuns: Int?
    let pumpSeconds: Int?
    let drainRuns: Int?
    let drainSeconds: Int?
    let flowSeconds: Int?
    let exchanges: Int?

    private enum CodingKeys: String, CodingKey {
        case pumpRuns, pumpSeconds, drainRuns, drainSeconds, flowSeconds, exchanges
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        pumpRuns = try? container.decode(Int.self, forKey: .pumpRuns)
        pumpSeconds = try? container.decode(Int.self, forKey: .pumpSeconds)
        drainRuns = try? container.decode(Int.self, forKey: .drainRuns)
        drainSeconds = try? container.decode(Int.self, forKey: .drainSeconds)
        flowSeconds = try? container.decode(Int.self, forKey: .flowSeconds)
        exchanges = try? container.decode(Int.self, forKey: .exchanges)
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
    let ota: WireOTA?
    let sensors: Lenient<WireSensors>?
    let intake: Lenient<WireIntake>?
    let counters: Lenient<WireCounters>?
    let photos: Bool?
}

struct WireMessage: Decodable {
    let v: Int
    let ack: String?
    let state: WireState?
    let error: String?
}
