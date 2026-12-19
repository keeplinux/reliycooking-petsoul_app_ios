import Foundation

public enum CatGender: String, CaseIterable, Codable, Hashable, Sendable {
    case male
    case female

    public var displayName: String {
        switch self {
        case .male: "公猫"
        case .female: "母猫"
        }
    }
}

public enum CatCoat: String, CaseIterable, Codable, Hashable, Sendable {
    case milk
    case blueWhite
    case tuxedo
    case calico
    case orange
    case charcoal

    public var displayName: String {
        switch self {
        case .milk: "奶糖"
        case .blueWhite: "蓝白"
        case .tuxedo: "乌云踏雪"
        case .calico: "三花"
        case .orange: "橘猫"
        case .charcoal: "炭灰"
        }
    }
}

public struct CatProfile: Codable, Hashable, Identifiable, Sendable {
    public static let maximumNameLength = 16

    public let id: String
    public let name: String
    public let gender: CatGender
    public let coat: CatCoat
    public let adoptedAt: Date
    public let breedName: String?
    public let studioCoatJSON: String?
    public let avatarPNGData: Data?

    public init(
        id: String = UUID().uuidString.lowercased(),
        name: String,
        gender: CatGender,
        coat: CatCoat,
        adoptedAt: Date = Date(),
        breedName: String? = nil,
        studioCoatJSON: String? = nil,
        avatarPNGData: Data? = nil
    ) {
        self.id = id
        self.name = name
        self.gender = gender
        self.coat = coat
        self.adoptedAt = adoptedAt
        self.breedName = breedName
        self.studioCoatJSON = studioCoatJSON
        self.avatarPNGData = avatarPNGData
    }

    /// Trims a raw name and returns nil when it is empty or too long.
    public static func normalizedName(_ raw: String) -> String? {
        let value = raw
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty,
              value.count <= maximumNameLength,
              !value.unicodeScalars.contains(where: {
                  CharacterSet.newlines.contains($0)
                      || CharacterSet.controlCharacters.contains($0)
              })
        else {
            return nil
        }
        return value
    }
}

/// Account-scoped local cat profiles. No server or backup is implied; the
/// account id is part of the UserDefaults dictionary key.
public struct CatRegistry {
    private let defaults: UserDefaults
    private var profilesByAccount: [String: [CatProfile]]

    private static let storageKey = "silifield.native.cats.v1"

    public init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        if let data = defaults.data(forKey: Self.storageKey),
           let decoded = try? JSONDecoder().decode(
               [String: [CatProfile]].self,
               from: data
           )
        {
            profilesByAccount = decoded
        } else {
            profilesByAccount = [:]
        }
    }

    public func cats(for accountID: String) -> [CatProfile] {
        (profilesByAccount[accountID] ?? []).sorted { lhs, rhs in
            if lhs.adoptedAt == rhs.adoptedAt { return lhs.id < rhs.id }
            return lhs.adoptedAt < rhs.adoptedAt
        }
    }

    @discardableResult
    public mutating func upsert(
        _ profile: CatProfile,
        for accountID: String
    ) -> Bool {
        var cats = profilesByAccount[accountID] ?? []
        let existed = cats.contains { $0.id == profile.id }
        cats.removeAll { $0.id == profile.id }
        cats.append(profile)
        profilesByAccount[accountID] = cats
        persist()
        return existed
    }

    @discardableResult
    public mutating func remove(id: String, for accountID: String) -> Bool {
        guard var cats = profilesByAccount[accountID],
              let index = cats.firstIndex(where: { $0.id == id })
        else {
            return false
        }
        cats.remove(at: index)
        profilesByAccount[accountID] = cats
        persist()
        return true
    }

    public mutating func removeAll() {
        profilesByAccount.removeAll()
        defaults.removeObject(forKey: Self.storageKey)
    }

    private func persist() {
        guard let data = try? JSONEncoder().encode(profilesByAccount) else { return }
        defaults.set(data, forKey: Self.storageKey)
    }
}
