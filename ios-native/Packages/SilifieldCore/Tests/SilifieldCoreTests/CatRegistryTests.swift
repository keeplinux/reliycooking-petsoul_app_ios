import Foundation
import Testing
@testable import SilifieldCore

@Suite("Local cat registry")
struct CatRegistryTests {
    private func freshDefaults() throws -> UserDefaults {
        let name = "silifield.cat.tests.\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: name))
        defaults.removePersistentDomain(forName: name)
        return defaults
    }

    private func cat(
        id: String = "cat-1",
        name: String = "Mochi",
        at date: Date = Date(timeIntervalSince1970: 1_800_000_000)
    ) -> CatProfile {
        CatProfile(
            id: id,
            name: name,
            gender: .female,
            coat: .blueWhite,
            adoptedAt: date
        )
    }

    @Test("Upsert keeps one account-scoped cat and persists it")
    func upsertAndIsolation() throws {
        let defaults = try freshDefaults()
        var registry = CatRegistry(defaults: defaults)
        let first = cat()
        let insertedFirst = registry.upsert(first, for: "demo:local")
        #expect(!insertedFirst)
        #expect(registry.cats(for: "demo:local") == [first])

        let updated = cat(name: "Momo")
        let replacedExisting = registry.upsert(updated, for: "demo:local")
        #expect(replacedExisting)
        #expect(registry.cats(for: "demo:local") == [updated])
        #expect(registry.cats(for: "another:account").isEmpty)

        let reloaded = CatRegistry(defaults: defaults)
        #expect(reloaded.cats(for: "demo:local") == [updated])
        #expect(reloaded.cats(for: "another:account").isEmpty)
    }

    @Test("Cats are ordered by adoption and removal only touches one account")
    func orderingAndRemoval() throws {
        let defaults = try freshDefaults()
        var registry = CatRegistry(defaults: defaults)
        let first = cat(id: "a", at: Date(timeIntervalSince1970: 100))
        let second = cat(id: "b", at: Date(timeIntervalSince1970: 200))
        registry.upsert(second, for: "one")
        registry.upsert(first, for: "one")
        registry.upsert(cat(id: "c"), for: "two")

        #expect(registry.cats(for: "one").map(\.id) == ["a", "b"])
        let removed = registry.remove(id: "a", for: "one")
        #expect(removed)
        #expect(registry.cats(for: "one").map(\.id) == ["b"])
        let removedMissing = registry.remove(id: "missing", for: "one")
        #expect(!removedMissing)
        #expect(registry.cats(for: "two").count == 1)
        registry.removeAll()
        #expect(registry.cats(for: "one").isEmpty)
        #expect(CatRegistry(defaults: defaults).cats(for: "two").isEmpty)
    }

    @Test("Names are trimmed and limited without allowing control characters")
    func nameValidation() {
        #expect(CatProfile.normalizedName("  Mochi  ") == "Mochi")
        #expect(CatProfile.normalizedName("   ") == nil)
        #expect(CatProfile.normalizedName(String(repeating: "猫", count: 16)) != nil)
        #expect(CatProfile.normalizedName(String(repeating: "猫", count: 17)) == nil)
        #expect(CatProfile.normalizedName("Mochi\nTwo") == nil)
        #expect(CatProfile.normalizedName("Mochi\u{0007}") == nil)
    }
}
