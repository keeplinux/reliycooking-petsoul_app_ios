import Testing
import UIKit
@testable import Silifield
import SilifieldCore

@Suite("Native app model")
@MainActor
struct AppModelTests {
    private func freshDefaults() throws -> UserDefaults {
        let name = "silifield.native.tests.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: name))
        defaults.removePersistentDomain(forName: name)
        return defaults
    }

    @Test("Demo sign-in is persisted and can be cleared")
    func demoAccountPersistence() throws {
        let defaults = try freshDefaults()
        let first = AppModel(defaults: defaults)
        #expect(first.account == nil)

        first.signInWithDemo()
        #expect(first.account == .localDemo)
        #expect(first.account?.id == "demo:local")

        let second = AppModel(defaults: defaults)
        #expect(second.account == .localDemo)

        second.signOut()
        #expect(second.account == nil)
        #expect(AppModel(defaults: defaults).account == nil)
        #expect(second.path.isEmpty)
    }

    @Test("Brand font is available to UIKit and SwiftUI")
    func bundledBrandFont() {
        #expect(UIFont(name: "Huiwen-mincho", size: 16) != nil)
    }
}
