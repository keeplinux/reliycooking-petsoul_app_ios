import Foundation

enum AppRoute: Hashable, Sendable {
    case mothership
    case probe
    case scan(expectedSN: String? = nil)
    case provision
    case deviceControl(String)
    case catStudio(String?)
}
