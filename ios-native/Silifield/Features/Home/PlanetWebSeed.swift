import Foundation
import SilifieldCore

/// Narrow, secret-free state written into the Web 3D island's localStorage.
/// The Web app still owns its own render copy; this snapshot lets the current
/// native account, devices and cat profiles appear on the shared planet.
struct PlanetWebSeed: Hashable {
    let account: Account
    let devices: [DeviceRecord]
    let cats: [CatProfile]
    /// Last successful LAN receipt per device. The snapshot never invents an
    /// online flag: a device is online only while that receipt is fresh.
    var deviceLastSeen: [String: Date] = [:]
    var deviceFlow: [String: Bool] = [:]
    var referenceDate: Date = Date()
    var onlineWindow: TimeInterval = 90

    // The clock and the freshness window are policy, not identity: HomeView
    // rebuilds the WebView whenever the seed changes, and a new `Date()` on
    // every render would reload the island each time the home view updates.
    static func == (lhs: PlanetWebSeed, rhs: PlanetWebSeed) -> Bool {
        lhs.account == rhs.account
            && lhs.devices == rhs.devices
            && lhs.cats == rhs.cats
            && lhs.deviceLastSeen == rhs.deviceLastSeen
            && lhs.deviceFlow == rhs.deviceFlow
    }

    func hash(into hasher: inout Hasher) {
        hasher.combine(account)
        hasher.combine(devices)
        hasher.combine(cats)
        hasher.combine(deviceLastSeen)
        hasher.combine(deviceFlow)
    }

    /// Stable signature for deciding whether the live Web 3D island needs to reload.
    /// Ignores nanosecond `deviceLastSeen` timestamp ticks while a device's online
    /// state remains unchanged, preventing background reload churn.
    var reloadSignature: String {
        let onlinePairs = devices.map { "\($0.sn):\(isOnline($0) ? 1 : 0):\(deviceFlow[$0.sn] == true ? 1 : 0)" }
        let catPairs = cats.map { "\($0.id):\($0.name):\($0.breedName ?? ""):\($0.coat.rawValue):\($0.studioCoatJSON ?? "")" }
        return [
            account.id,
            devices.map(\.sn).joined(separator: ","),
            onlinePairs.joined(separator: ","),
            catPairs.joined(separator: "|"),
        ].joined(separator: "##")
    }

    var payload: [String: Any] {
        [
            "account": webAccount,
            "devices": devices.map(makeDevice),
            "pets": cats.map(makePet),
        ]
    }

    var scriptSource: String {
        let json: String
        if let data = try? JSONSerialization.data(
            withJSONObject: payload,
            options: [.sortedKeys]
        ), let encoded = String(data: data, encoding: .utf8) {
            json = encoded
        } else {
            json = "{}"
        }
        return """
        (() => {
          try {
            const seed = \(json);
            const owner = encodeURIComponent(seed.account.id);
            localStorage.setItem('pet-smart-app:account', JSON.stringify(seed.account));
            localStorage.setItem('pet-smart-app:devices-v3:' + owner, JSON.stringify(seed.devices));
            localStorage.setItem('pet-smart-app:pets:' + owner, JSON.stringify(seed.pets));
            const partnerKey = 'silifield:planet-partners:' + owner;
            let partners = {};
            try { partners = JSON.parse(localStorage.getItem(partnerKey) || '{}') || {}; } catch (_) {}
            if (seed.pets.length && !partners.petId) partners.petId = seed.pets[0].id;
            const station = seed.devices.find(device => device.productId === 'smart-water');
            if (station && !partners.deviceId) partners.deviceId = station.id;
            localStorage.setItem(partnerKey, JSON.stringify(partners));
          } catch (_) {}
        })();
        """
    }

    private var webAccount: [String: Any] {
        // The old Web account parser only accepts phone/wechat. The native
        // demo id stays "demo:local" so both sides share the same scope.
        let method = account.method == .phone ? "phone" : "wechat"
        let identifier = account.method == .demo ? "demo_local" : account.identifier
        return [
            "id": account.id,
            "method": method,
            "identifier": identifier,
        ]
    }

    private func makeDevice(_ record: DeviceRecord) -> [String: Any] {
        var payload: [String: Any] = [
            "id": "dev-\(record.sn)",
            "kind": kind(for: record.productId),
            "productId": record.productId,
            "name": record.displayName,
            "online": isOnline(record),
            "sn": record.sn,
            // The native record keeps no BLE MAC, and the WiFi name stays out
            // of the Web snapshot on purpose.
            "mac": "",
            "wifiSsid": NSNull(),
            "source": "scan",
            "status": "bound",
            "boundAt": Int(record.boundAt.timeIntervalSince1970 * 1000),
        ]
        if let flow = deviceFlow[record.sn] {
            payload["flowEnabled"] = flow
        }
        return payload
    }

    private func isOnline(_ record: DeviceRecord) -> Bool {
        guard let seen = deviceLastSeen[record.sn] else { return false }
        return referenceDate.timeIntervalSince(seen) <= onlineWindow
    }

    private func kind(for productId: String) -> String {
        switch productId {
        case "smart-water": "water"
        case "smart-feeder": "feeder"
        case "auto-litter": "litter"
        case "pet-camera": "camera"
        case "pet-tracker": "tracker"
        default: "generic"
        }
    }

    private func makePet(_ profile: CatProfile) -> [String: Any] {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0) ?? .current
        let parts = calendar.dateComponents([.year, .month, .day], from: profile.adoptedAt)
        let birthday = String(
            format: "%04d-%02d-%02d",
            parts.year ?? 2026,
            parts.month ?? 1,
            parts.day ?? 1
        )
        var coat: [String: Any]
        if let raw = profile.studioCoatJSON,
           let data = raw.data(using: .utf8),
           let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        {
            coat = parsed
        } else {
            coat = [
                // The studio asset lets the planet draw the real breed mesh, pattern
                // and fur; `solid` stays as the fallback when that asset fails.
                "asset": "bluewhite-v1",
                "vertices": "",
                "shape": profile.coat.webShape,
                "solid": profile.coat.seedColor,
            ]
            if let preset = profile.coat.webPreset {
                coat["preset"] = preset
            }
        }
        return [
            "id": profile.id,
            "name": profile.name,
            "birthday": birthday,
            "gender": profile.gender.rawValue,
            "breed": profile.breedName ?? profile.coat.displayName,
            "coat": coat,
            "model": [
                "color": profile.coat.seedColor,
                "scale": 1,
                "pattern": profile.coat.seedPattern,
            ],
        ]
    }
}

private extension CatCoat {
    var seedColor: String {
        switch self {
        case .milk: "#F0E4D2"
        case .blueWhite: "#8496AD"
        case .tuxedo: "#323136"
        case .calico: "#F2E5D2"
        case .orange: "#D7A066"
        case .charcoal: "#55565F"
        }
    }

    var seedPattern: String {
        switch self {
        case .blueWhite: "socks"
        case .tuxedo, .calico: "patch"
        case .milk, .orange, .charcoal: "solid"
        }
    }

    /// Web breed whose anatomy carries this native preset.
    var webBreed: String {
        switch self {
        case .milk: "纯白猫"
        case .blueWhite: "英短蓝白"
        case .tuxedo, .charcoal: "黑猫"
        case .calico: "三花猫"
        case .orange: "橘猫"
        }
    }

    var webBody: String {
        switch self {
        case .milk, .blueWhite, .orange: "圆润"
        case .tuxedo, .calico: "匀称"
        case .charcoal: "修长"
        }
    }

    /// Fur sliders so every preset renders with fibres on the planet.
    var webFur: [String: Int] {
        switch self {
        case .milk: ["毛发长度": 46, "毛发密度": 82, "毛发蓬松度": 84, "尾巴蓬松度": 82]
        case .blueWhite: ["毛发长度": 30, "毛发密度": 76]
        case .tuxedo: ["毛发长度": 30, "毛发密度": 76]
        case .calico: ["毛发长度": 36, "毛发密度": 80]
        case .orange: ["毛发长度": 32, "毛发密度": 78]
        case .charcoal: ["毛发长度": 28, "毛发密度": 74]
        }
    }

    /// Palette override for presets the Web breeds do not cover natively.
    var webPreset: [String: Any]? {
        switch self {
        case .milk: ["base": seedColor, "accent": seedColor, "pattern": "solid"]
        case .tuxedo: ["base": seedColor, "accent": "#fff8ed", "pattern": "bicolor"]
        case .charcoal: ["base": seedColor, "accent": seedColor, "pattern": "solid"]
        case .blueWhite, .calico, .orange: nil
        }
    }

    var webShape: [String: Any] {
        [
            "blueVersion": 1,
            "body": webBody,
            "breed": webBreed,
            "values": webFur,
        ]
    }
}
