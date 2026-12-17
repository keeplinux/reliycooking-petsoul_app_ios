import DeviceLAN
import Testing

@Suite("OTA trust key in the app bundle")
struct WaterOTAKeyTests {
    @Test("The signed-update public key is present in the iOS app resources")
    func bundledPublicKey() throws {
        #expect(try WaterOTAPublicKey.bundled().count == 65)
    }
}
