import Foundation
import SilifieldCore
import Testing
@testable import Silifield

@Suite("Route B web seed")
struct PlanetWebSeedTests {
    private static let boundAt = Date(timeIntervalSince1970: 1_800_000_000)

    private static func waterRecord() -> DeviceRecord {
        DeviceRecord(
            sn: "WATER-0001",
            productId: "smart-water",
            wifiSsid: "Studio 2.4G",
            ip: "192.168.1.19",
            boundAt: boundAt,
            rssi: -42
        )
    }

    @Test("Native account, devices and cats take the web-compatible shape")
    func payloadMapping() throws {
        let seed = PlanetWebSeed(
            account: .localDemo,
            devices: [Self.waterRecord()],
            cats: [
                CatProfile(
                    id: "cat-mochi",
                    name: "Mochi",
                    gender: .female,
                    coat: .tuxedo,
                    adoptedAt: Self.boundAt
                ),
            ]
        )

        let account = try #require(seed.payload["account"] as? [String: Any])
        #expect(account["id"] as? String == "demo:local")
        #expect(account["method"] as? String == "wechat")
        #expect(account["identifier"] as? String == "demo_local")

        let devices = try #require(seed.payload["devices"] as? [[String: Any]])
        #expect(devices.count == 1)
        #expect(devices[0]["id"] as? String == "dev-WATER-0001")
        #expect(devices[0]["kind"] as? String == "water")
        #expect(devices[0]["status"] as? String == "bound")
        #expect(devices[0]["boundAt"] as? Int == 1_800_000_000_000)
        // No LAN receipt in this seed, so the device must not claim to be online.
        #expect(devices[0]["online"] as? Bool == false)
        #expect(devices[0]["flowEnabled"] == nil)

        let pets = try #require(seed.payload["pets"] as? [[String: Any]])
        #expect(pets.count == 1)
        #expect(pets[0]["id"] as? String == "cat-mochi")
        #expect(pets[0]["name"] as? String == "Mochi")
        #expect(pets[0]["gender"] as? String == "female")
        #expect(pets[0]["breed"] as? String == "乌云踏雪")
        #expect(pets[0]["birthday"] as? String == "2027-01-15")
        let model = try #require(pets[0]["model"] as? [String: Any])
        #expect(model["color"] as? String == "#323136")
        #expect(model["pattern"] as? String == "patch")
        let coat = try #require(pets[0]["coat"] as? [String: Any])
        #expect(coat["asset"] as? String == "bluewhite-v1")
        #expect(coat["vertices"] as? String == "")
        #expect(coat["solid"] as? String == "#323136")
        let shape = try #require(coat["shape"] as? [String: Any])
        #expect(shape["breed"] as? String == "黑猫")
        #expect(shape["body"] as? String == "匀称")
        let values = try #require(shape["values"] as? [String: Int])
        #expect(values["毛发长度"] == 30)
        #expect(values["毛发密度"] == 76)
        let preset = try #require(coat["preset"] as? [String: Any])
        #expect(preset["base"] as? String == "#323136")
        #expect(preset["accent"] as? String == "#fff8ed")
        #expect(preset["pattern"] as? String == "bicolor")
    }

    @Test("Every native coat maps to a web breed, body and fur values")
    func coatMapping() throws {
        for coat in CatCoat.allCases {
            let seed = PlanetWebSeed(
                account: .localDemo,
                devices: [],
                cats: [
                    CatProfile(id: "cat-\(coat.rawValue)", name: "猫", gender: .male, coat: coat),
                ]
            )
            let pets = try #require(seed.payload["pets"] as? [[String: Any]])
            let webCoat = try #require(pets[0]["coat"] as? [String: Any])
            let shape = try #require(webCoat["shape"] as? [String: Any])
            #expect(shape["breed"] as? String != nil)
            #expect(shape["body"] as? String != nil)
            let values = try #require(shape["values"] as? [String: Int])
            #expect((values["毛发长度"] ?? 0) > 0)
            #expect((values["毛发密度"] ?? 0) > 0)
        }
    }

    @Test("A fresh LAN receipt marks the device online and carries its flow state")
    func deviceLiveState() throws {
        let now = Date(timeIntervalSince1970: 2_000_000_000)
        let seed = PlanetWebSeed(
            account: .localDemo,
            devices: [Self.waterRecord()],
            cats: [],
            deviceLastSeen: ["WATER-0001": now.addingTimeInterval(-30)],
            deviceFlow: ["WATER-0001": true],
            referenceDate: now
        )
        let devices = try #require(seed.payload["devices"] as? [[String: Any]])
        #expect(devices[0]["online"] as? Bool == true)
        #expect(devices[0]["flowEnabled"] as? Bool == true)
    }

    @Test("A stale LAN receipt stops claiming the device is online")
    func deviceStaleState() throws {
        let now = Date(timeIntervalSince1970: 2_000_000_000)
        let seed = PlanetWebSeed(
            account: .localDemo,
            devices: [Self.waterRecord()],
            cats: [],
            deviceLastSeen: ["WATER-0001": now.addingTimeInterval(-600)],
            deviceFlow: ["WATER-0001": true],
            referenceDate: now
        )
        let devices = try #require(seed.payload["devices"] as? [[String: Any]])
        #expect(devices[0]["online"] as? Bool == false)
        // The last known flow setting stays, the reachability claim does not.
        #expect(devices[0]["flowEnabled"] as? Bool == true)
    }

    @Test("The clock does not change the seed identity, so the island is not rebuilt on render")
    func identityIgnoresClock() {
        let now = Date(timeIntervalSince1970: 2_000_000_000)
        let first = PlanetWebSeed(
            account: .localDemo,
            devices: [Self.waterRecord()],
            cats: [],
            referenceDate: now
        )
        let second = PlanetWebSeed(
            account: .localDemo,
            devices: [Self.waterRecord()],
            cats: [],
            referenceDate: now.addingTimeInterval(1_000)
        )
        #expect(first == second)
        #expect(first.hashValue == second.hashValue)

        var changed = second
        changed.deviceLastSeen = ["WATER-0001": now]
        #expect(first != changed)
    }

    @Test("Seed script carries scoped data but no native network or secret fields")
    func scriptAndPrivacyBoundary() {
        let seed = PlanetWebSeed(
            account: .localDemo,
            devices: [Self.waterRecord()],
            cats: []
        )
        let script = seed.scriptSource
        #expect(script.contains("pet-smart-app:account"))
        #expect(script.contains("pet-smart-app:devices-v3:' + owner"))
        #expect(script.contains("pet-smart-app:pets:' + owner"))
        #expect(script.contains("silifield:planet-partners:' + owner"))
        #expect(script.contains("encodeURIComponent"))
        #expect(script.contains("192.168.1.19") == false)
        #expect(script.contains("Studio 2.4G") == false)
        #expect(script.lowercased().contains("token") == false)
    }

    @Test("Phone accounts keep their method and identifier")
    func phoneAccount() throws {
        let seed = PlanetWebSeed(
            account: Account(
                id: "phone:13800138000",
                method: .phone,
                identifier: "13800138000"
            ),
            devices: [],
            cats: []
        )
        let account = try #require(seed.payload["account"] as? [String: Any])
        #expect(account["method"] as? String == "phone")
        #expect(account["identifier"] as? String == "13800138000")
    }
}

@Suite("Route B web bridge")
struct PlanetWebBridgeTests {
    @Test("Web bridge accepts only known target kinds with ids")
    func targetDecoding() {
        #expect(
            PlanetWebTarget(messageBody: ["kind": "pet", "id": "cat-mochi"])
                == .pet("cat-mochi")
        )
        #expect(
            PlanetWebTarget(messageBody: ["kind": "device", "id": "dev-WATER-0001"])
                == .device("dev-WATER-0001")
        )
        #expect(
            PlanetWebTarget(messageBody: ["kind": "device", "id": ""]) == nil
        )
        #expect(
            PlanetWebTarget(messageBody: ["kind": "newPet", "id": ""]) == .newPet
        )
        #expect(
            PlanetWebTarget(messageBody: ["kind": "newPet", "id": "unexpected"]) == nil
        )
        #expect(
            PlanetWebTarget(messageBody: ["kind": "navigation", "id": "x"]) == nil
        )
        #expect(PlanetWebTarget(messageBody: "not an object") == nil)
    }

    @Test("Thermal policy escalates on fair/serious/critical or low power mode")
    func thermalPolicyTiers() {
        #expect(PlanetThermalPolicy.tier(for: .nominal, lowPowerMode: false) == 0)
        #expect(PlanetThermalPolicy.tier(for: .nominal, lowPowerMode: true) == 1)
        #expect(PlanetThermalPolicy.tier(for: .fair, lowPowerMode: false) == 1)
        #expect(PlanetThermalPolicy.tier(for: .fair, lowPowerMode: true) == 1)
        #expect(PlanetThermalPolicy.tier(for: .serious, lowPowerMode: false) == 2)
        #expect(PlanetThermalPolicy.tier(for: .critical, lowPowerMode: false) == 2)
    }

    @Test("Custom 3D studio coat JSON passes through verbatim to PlanetWebSeed")
    func studioCoatPassthrough() throws {
        let coatJSON = #"{"asset":"bluewhite-v1","vertices":"AAAA","shape":{"breed":"缅因猫","body":"圆润","values":{"毛发长度":78,"毛发密度":88}}}"#
        let cat = CatProfile(
            id: "cat-maine",
            name: "大狮",
            gender: .male,
            coat: .orange,
            breedName: "缅因猫",
            studioCoatJSON: coatJSON
        )
        let seed = PlanetWebSeed(account: .localDemo, devices: [], cats: [cat])
        let pets = try #require(seed.payload["pets"] as? [[String: Any]])
        let first = try #require(pets.first)
        #expect(first["breed"] as? String == "缅因猫")
        let coat = try #require(first["coat"] as? [String: Any])
        #expect(coat["vertices"] as? String == "AAAA")
        let shape = try #require(coat["shape"] as? [String: Any])
        #expect(shape["breed"] as? String == "缅因猫")
    }
}
