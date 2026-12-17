import Foundation
import SilifieldCore
import Testing
@testable import Silifield

@Suite("Cat profiles in the app model")
@MainActor
struct CatModelTests {
    private func freshDefaults() throws -> UserDefaults {
        let name = "silifield.cat.app.tests.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: name))
        defaults.removePersistentDomain(forName: name)
        return defaults
    }

    @Test("Cats persist, update in place, validate names, and can be removed")
    func lifecycle() throws {
        let defaults = try freshDefaults()
        let app = AppModel(defaults: defaults)
        app.signInWithDemo()

        let created = try #require(
            app.addCat(name: "  Mochi  ", gender: .female, coat: .blueWhite)
        )
        #expect(created.name == "Mochi")
        #expect(app.cats == [created])

        let reloaded = AppModel(defaults: defaults)
        #expect(reloaded.account == .localDemo)
        #expect(reloaded.cats == [created])

        let adoptedAt = created.adoptedAt
        #expect(
            reloaded.updateCat(
                id: created.id,
                name: "Momo",
                gender: .male,
                coat: .tuxedo
            ) != nil
        )
        #expect(reloaded.cats.count == 1)
        #expect(reloaded.cats.first?.id == created.id)
        #expect(reloaded.cats.first?.name == "Momo")
        #expect(reloaded.cats.first?.gender == .male)
        #expect(reloaded.cats.first?.coat == .tuxedo)
        #expect(reloaded.cats.first?.adoptedAt == adoptedAt)

        #expect(reloaded.addCat(name: "   ", gender: .male, coat: .milk) == nil)
        #expect(reloaded.cats.count == 1)

        let persisted = AppModel(defaults: defaults)
        #expect(persisted.cats.first?.name == "Momo")
        persisted.removeCat(id: created.id)
        #expect(persisted.cats.isEmpty)
        #expect(AppModel(defaults: defaults).cats.isEmpty)
    }

    @Test("Signing out hides cats and signing back in restores the account profiles")
    func accountSession() throws {
        let defaults = try freshDefaults()
        let app = AppModel(defaults: defaults)
        app.signInWithDemo()
        _ = app.addCat(name: "Mochi", gender: .female, coat: .calico)

        app.signOut()
        #expect(app.cats.isEmpty)
        app.signInWithDemo()
        #expect(app.cats.map(\.name) == ["Mochi"])
        #expect(app.cats.first?.coat == .calico)
    }
}
