import Foundation
import SilifieldCore

/// Narrow, secret-free state written into the Web 3D island's localStorage.
/// The Web app still owns its own render copy; this snapshot lets the current
/// native account, devices and cat profiles appear on the shared planet.
struct PlanetWebSeed: Hashable {
    let account: Account
    let devices: [DeviceRecord]
    let cats: [CatProfile]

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
        [
            "id": "dev-\(record.sn)",
            "kind": kind(for: record.productId),
            "productId": record.productId,
            "name": record.displayName,
            "online": true,
            "sn": record.sn,
            "mac": "",
            "wifiSsid": NSNull(),
            "source": "scan",
            "status": "bound",
            "boundAt": Int(record.boundAt.timeIntervalSince1970 * 1000),
        ]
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
        return [
            "id": profile.id,
            "name": profile.name,
            "birthday": birthday,
            "gender": profile.gender.rawValue,
            "breed": profile.coat.displayName,
            "coat": [
                "asset": "",
                "vertices": "",
                "solid": profile.coat.seedColor,
            ],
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
}
