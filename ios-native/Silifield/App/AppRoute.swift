import Foundation

enum AppRoute: Hashable, Sendable {
    case mothership
    case probe
    case scan
    case provision
    case deviceControl(String)
    case catStudio(String?)
}
