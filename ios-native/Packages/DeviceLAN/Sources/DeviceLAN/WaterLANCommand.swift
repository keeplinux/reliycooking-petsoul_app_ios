import Foundation

/// The control actions supported by the water device LAN endpoint. Values are
/// serialized exactly as the firmware contract expects.
public enum WaterLANCommand: Equatable, Sendable {
    case status
    case light(mode: String)
    case pump(seconds: Int?)
    case flow(on: Bool)
    case drain(open: Bool)
    case exchange(drainSeconds: Int?, fillSeconds: Int?)
    case simulation(on: Bool)
    case photoList
    case photo(index: Int, id: Int?)

    var jsonObject: [String: Any] {
        switch self {
        case .status:
            return ["action": "status"]
        case let .light(mode):
            return ["action": "light", "mode": mode]
        case let .pump(seconds):
            var object: [String: Any] = ["action": "pump"]
            if let seconds { object["seconds"] = seconds }
            return object
        case let .flow(on):
            return ["action": "flow", "on": on]
        case let .drain(open):
            return ["action": "drain", "open": open]
        case let .exchange(drainSeconds, fillSeconds):
            var object: [String: Any] = ["action": "exchange"]
            if let drainSeconds { object["drainSeconds"] = drainSeconds }
            if let fillSeconds { object["fillSeconds"] = fillSeconds }
            return object
        case let .simulation(on):
            return ["action": "sim", "on": on]
        case .photoList:
            return ["action": "photoList"]
        case let .photo(index, id):
            var object: [String: Any] = ["action": "photo", "index": index]
            if let id { object["id"] = id }
            return object
        }
    }
}
