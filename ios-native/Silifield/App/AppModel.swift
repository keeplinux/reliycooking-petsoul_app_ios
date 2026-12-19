import Combine
import DeviceLAN
import DeviceLink
import Foundation
import SilifieldCore

struct PlanetLocateRequest: Equatable, Sendable {
    let kind: String
    let id: String
    let nonce: UUID

    init(kind: String, id: String, nonce: UUID = UUID()) {
        self.kind = kind
        self.id = id
        self.nonce = nonce
    }
}

@MainActor
final class AppModel: ObservableObject {
    @Published private(set) var account: Account?
    @Published var path: [AppRoute] = []
    @Published private(set) var devices: [DeviceRecord] = []
    @Published private(set) var cats: [CatProfile] = []
    @Published private(set) var pendingProvisioningPayload: QrPayload?
    @Published private(set) var pendingProvisioningExpectedSN: String?
    @Published var pendingPlanetLocate: PlanetLocateRequest?
    /// Last successful LAN receipt per device. The planet snapshot only claims
    /// a device is online while that receipt is still fresh.
    @Published private(set) var deviceLastSeen: [String: Date] = [:]
    @Published private(set) var deviceFlow: [String: Bool] = [:]

    private let defaults: UserDefaults
    private var registry: DeviceRegistry
    private var catRegistry: CatRegistry
    private let credentialStore: any DeviceCredentialStore
    private static let accountKey = "silifield.native.account.v1"

    init(
        defaults: UserDefaults = .standard,
        credentialStore: any DeviceCredentialStore = KeychainDeviceCredentialStore()
    ) {
        self.defaults = defaults
        self.credentialStore = credentialStore
        var registry = DeviceRegistry(defaults: defaults)
        var catRegistry = CatRegistry(defaults: defaults)
        #if DEBUG
        let arguments = ProcessInfo.processInfo.arguments
        if arguments.contains("-reset-account") {
            defaults.removeObject(forKey: Self.accountKey)
            registry.removeAll()
            catRegistry.removeAll()
        }
        #endif
        self.registry = registry
        self.catRegistry = catRegistry

        #if DEBUG
        if arguments.contains("-demo-account") {
            account = .localDemo
        } else {
            account = Self.readAccount(from: defaults)
        }
        #else
        account = Self.readAccount(from: defaults)
        #endif

        var loadedDevices = account.map { registry.devices(for: $0.id) } ?? []
        #if DEBUG
        if arguments.contains("-clear-demo-device"), let account {
            registry.remove(sn: "UI-TEST-0001", for: account.id)
            try? credentialStore.remove(accountID: account.id, sn: "UI-TEST-0001")
            self.registry = registry
            loadedDevices = registry.devices(for: account.id)
        }
        #endif
        #if DEBUG
        if arguments.contains("-seed-demo-device"), let account {
            // `UI-TEST-0001` is not a real device; never let a previous manual
            // run leave a credential that makes the UI test look connected.
            try? credentialStore.remove(accountID: account.id, sn: "UI-TEST-0001")
            let record = DeviceRecord(
                sn: "UI-TEST-0001",
                productId: "smart-water",
                wifiSsid: "Studio 2.4G",
                ip: "192.168.1.19",
                boundAt: Date(timeIntervalSince1970: 1_800_000_000),
                rssi: -48
            )
            registry.upsert(record, for: account.id)
            self.registry = registry
            loadedDevices = registry.devices(for: account.id)
        }
        #endif
        #if DEBUG
        if arguments.contains("-seed-demo-cat"), let account {
            catRegistry.upsert(
                CatProfile(
                    id: "cat-mochi",
                    name: "Mochi",
                    gender: .female,
                    coat: .tuxedo,
                    adoptedAt: Date(timeIntervalSince1970: 1_800_000_000)
                ),
                for: account.id
            )
            self.catRegistry = catRegistry
        }
        #endif
        devices = loadedDevices
        cats = account.map { catRegistry.cats(for: $0.id) } ?? []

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
        devices = registry.devices(for: demo.id)
        cats = catRegistry.cats(for: demo.id)
        path.removeAll()
        pendingProvisioningPayload = nil
        pendingProvisioningExpectedSN = nil
    }

    func signOut() {
        defaults.removeObject(forKey: Self.accountKey)
        account = nil
        path.removeAll()
        devices = []
        cats = []
        deviceLastSeen = [:]
        deviceFlow = [:]
        pendingProvisioningPayload = nil
        pendingProvisioningExpectedSN = nil
    }

    func showMothership() {
        path.append(.mothership)
    }

    func showProbe() {
        path.append(.probe)
    }

    func showScan(expectedSN: String? = nil) {
        path.append(.scan(expectedSN: expectedSN))
    }

    func showCatStudio(_ catID: String? = nil) {
        path.append(.catStudio(catID))
    }

    func showDeviceControl(sn: String) {
        guard device(forSN: sn) != nil else { return }
        path.append(.deviceControl(sn))
    }

    func locateOnPlanet(kind: String, id: String) {
        pendingPlanetLocate = PlanetLocateRequest(kind: kind, id: id)
        path.removeAll()
    }

    func device(forSN sn: String) -> DeviceRecord? {
        devices.first { $0.sn == sn }
    }

    func cat(forID id: String) -> CatProfile? {
        cats.first { $0.id == id }
    }

    @discardableResult
    func addCat(
        name: String,
        gender: CatGender,
        coat: CatCoat,
        breedName: String? = nil,
        studioCoatJSON: String? = nil,
        avatarPNGData: Data? = nil
    ) -> CatProfile? {
        guard let account,
              let normalized = CatProfile.normalizedName(name)
        else {
            return nil
        }
        let profile = CatProfile(
            name: normalized,
            gender: gender,
            coat: coat,
            breedName: breedName,
            studioCoatJSON: studioCoatJSON,
            avatarPNGData: avatarPNGData
        )
        catRegistry.upsert(profile, for: account.id)
        cats = catRegistry.cats(for: account.id)
        return profile
    }

    @discardableResult
    func updateCat(
        id: String,
        name: String,
        gender: CatGender,
        coat: CatCoat,
        breedName: String? = nil,
        studioCoatJSON: String? = nil,
        avatarPNGData: Data? = nil,
        preserveStudioCoat: Bool = true
    ) -> CatProfile? {
        guard let account,
              let current = cats.first(where: { $0.id == id }),
              let normalized = CatProfile.normalizedName(name)
        else {
            return nil
        }
        let nextCoatJSON = studioCoatJSON ?? (preserveStudioCoat && coat == current.coat && breedName == current.breedName ? current.studioCoatJSON : nil)
        let nextBreed = breedName ?? (nextCoatJSON != nil ? current.breedName : nil)
        let nextAvatar = avatarPNGData ?? (nextCoatJSON == current.studioCoatJSON && nextBreed == current.breedName ? current.avatarPNGData : nil)
        let profile = CatProfile(
            id: current.id,
            name: normalized,
            gender: gender,
            coat: coat,
            adoptedAt: current.adoptedAt,
            breedName: nextBreed,
            studioCoatJSON: nextCoatJSON,
            avatarPNGData: nextAvatar
        )
        catRegistry.upsert(profile, for: account.id)
        cats = catRegistry.cats(for: account.id)
        return profile
    }

    @discardableResult
    func saveStudioCat(
        existingID: String?,
        name: String,
        gender: CatGender,
        breedName: String,
        coatJSON: String,
        avatarPNGData: Data? = nil
    ) -> CatProfile? {
        let inferredCoat = Self.inferNativeCoat(forBreed: breedName)
        let normalizedCoat = coatJSON.isEmpty ? nil : coatJSON
        if let existingID, cats.contains(where: { $0.id == existingID }) {
            return updateCat(
                id: existingID,
                name: name,
                gender: gender,
                coat: inferredCoat,
                breedName: breedName,
                studioCoatJSON: normalizedCoat,
                avatarPNGData: avatarPNGData,
                preserveStudioCoat: false
            )
        }
        return addCat(
            name: name,
            gender: gender,
            coat: inferredCoat,
            breedName: breedName,
            studioCoatJSON: normalizedCoat,
            avatarPNGData: avatarPNGData
        )
    }

    private static func inferNativeCoat(forBreed breed: String) -> CatCoat {
        switch breed {
        case "纯白猫", "波斯猫", "布偶猫": .milk
        case "英短蓝白", "美短银虎斑", "德文卷毛猫": .blueWhite
        case "黑猫": .tuxedo
        case "三花猫": .calico
        case "橘猫", "缅因猫", "异国短毛猫", "阿比西尼亚猫": .orange
        case "暹罗猫": .charcoal
        default: .blueWhite
        }
    }

    func removeCat(id: String) {
        guard let account else { return }
        catRegistry.remove(id: id, for: account.id)
        cats = catRegistry.cats(for: account.id)
    }

    func beginProvisioning(payload: QrPayload, expectedSN: String? = nil) {
        guard payload.product == .smartWater else { return }
        if let expectedSN, payload.sn != expectedSN { return }
        pendingProvisioningPayload = payload
        pendingProvisioningExpectedSN = expectedSN
        if path.last != .provision {
            path.append(.provision)
        }
    }

    @discardableResult
    func recordProvisionedDevice(
        payload: QrPayload,
        result: ProvisionResult,
        rssi: Int
    ) -> DeviceRecord? {
        guard let account else { return nil }
        if let expectedSN = pendingProvisioningExpectedSN, payload.sn != expectedSN {
            return nil
        }
        let record = DeviceRecord(
            sn: payload.sn,
            productId: payload.productId,
            wifiSsid: result.ssid,
            ip: result.ip,
            boundAt: result.boundAt,
            rssi: rssi == 0 ? nil : rssi
        )
        registry.upsert(record, for: account.id)
        if let credential = DeviceCredential(ip: result.ip, tokenHex: payload.token) {
            _ = try? credentialStore.save(
                credential,
                accountID: account.id,
                sn: payload.sn
            )
        }
        devices = registry.devices(for: account.id)
        return record
    }

    func lanCredential(forSN sn: String) -> DeviceCredential? {
        guard let account else { return nil }
        return try? credentialStore.credential(accountID: account.id, sn: sn)
    }

    func removeDevice(sn: String) {
        guard let account else { return }
        registry.remove(sn: sn, for: account.id)
        try? credentialStore.remove(accountID: account.id, sn: sn)
        devices = registry.devices(for: account.id)
    }

    func rememberDeviceState(sn: String, flow: Bool) {
        deviceLastSeen[sn] = Date()
        deviceFlow[sn] = flow
    }

    func markDeviceUnreachable(sn: String) {
        deviceLastSeen[sn] = nil
    }

    func clearPendingProvisioning() {
        pendingProvisioningPayload = nil
        pendingProvisioningExpectedSN = nil
    }

    func showMothershipAfterProvisioning() {
        let targetSN = pendingProvisioningExpectedSN
        pendingProvisioningPayload = nil
        pendingProvisioningExpectedSN = nil
        if let targetSN {
            path = [.deviceControl(targetSN)]
        } else {
            path = [.mothership]
        }
    }

    func backToScanAfterProvisioning() {
        pendingProvisioningPayload = nil
        if path.last == .provision {
            path.removeLast()
        }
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
            return .scan(expectedSN: nil)
        case "catstudio":
            return .catStudio(nil)
        case "catstudio-existing":
            return .catStudio("cat-mochi")
        default:
            return nil
        }
    }
    #endif
}
