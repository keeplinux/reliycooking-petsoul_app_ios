import Foundation
import SilifieldCore
import Testing
@testable import Silifield

@Suite("Route B web seed")
struct PlanetWebSeedTests {
    @Test("Native account, devices and cats take the web-compatible shape")
    func payloadMapping() throws {
        let boundAt = Date(timeIntervalSince1970: 1_800_000_000)
        let seed = PlanetWebSeed(
            account: .localDemo,
            devices: [
                DeviceRecord(
                    sn: "WATER-0001",
                    productId: "smart-water",
                    wifiSsid: "Studio 2.4G",
                    ip: "192.168.1.19",
                    boundAt: boundAt,
                    rssi: -42
                ),
            ],
            cats: [
                CatProfile(
                    id: "cat-mochi",
                    name: "Mochi",
                    gender: .female,
                    coat: .tuxedo,
                    adoptedAt: boundAt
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
        #expect(coat["asset"] as? String == "")
        #expect(coat["vertices"] as? String == "")
        #expect(coat["solid"] as? String == "#323136")
    }

    @Test("Seed script carries scoped data but no native network or secret fields")
    func scriptAndPrivacyBoundary() {
        let seed = PlanetWebSeed(
            account: .localDemo,
            devices: [
                DeviceRecord(
                    sn: "WATER-0001",
                    productId: "smart-water",
                    wifiSsid: "Studio 2.4G",
                    ip: "192.168.1.19",
                    boundAt: Date(timeIntervalSince1970: 1_800_000_000)
                ),
            ],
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
}
