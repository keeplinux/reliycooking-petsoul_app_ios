import Combine
import Foundation
import SilifieldCore

@MainActor
final class AppModel: ObservableObject {
    @Published private(set) var account: Account?
    @Published var path: [AppRoute] = []

    private let defaults: UserDefaults
    private static let accountKey = "silifield.native.account.v1"

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        #if DEBUG
        let arguments = ProcessInfo.processInfo.arguments
        if arguments.contains("-reset-account") {
            defaults.removeObject(forKey: Self.accountKey)
        }
        if arguments.contains("-demo-account") {
            account = .localDemo
        } else {
            account = Self.readAccount(from: defaults)
        }
        #else
        account = Self.readAccount(from: defaults)
        #endif

        #if DEBUG
        if let route = Self.debugInitialRoute() {
            path = [route]
        }
        #endif
    }

    func signInWithDemo() {
        let demo = Account.localDemo
        account = demo
        if let data = try? JSONEncoder().encode(demo) {
            defaults.set(data, forKey: Self.accountKey)
        }
        path.removeAll()
    }

    func signOut() {
        defaults.removeObject(forKey: Self.accountKey)
        account = nil
        path.removeAll()
    }

    func showMothership() {
        path.append(.mothership)
    }

    func showProbe() {
        path.append(.probe)
    }

    func showScan() {
        path.append(.scan)
    }

    private static func readAccount(from defaults: UserDefaults) -> Account? {
        guard let data = defaults.data(forKey: accountKey) else { return nil }
        return try? JSONDecoder().decode(Account.self, from: data)
    }

    #if DEBUG
    private static func debugInitialRoute() -> AppRoute? {
        let arguments = ProcessInfo.processInfo.arguments
        guard let index = arguments.firstIndex(of: "-start-route"),
              arguments.indices.contains(index + 1)
        else {
            return nil
        }
        switch arguments[index + 1] {
        case "mothership":
            return .mothership
        case "probe":
            return .probe
        case "scan":
            return .scan
        default:
            return nil
        }
    }
    #endif
}
