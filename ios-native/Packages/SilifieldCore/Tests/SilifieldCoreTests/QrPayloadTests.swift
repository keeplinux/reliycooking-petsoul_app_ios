import Testing
@testable import SilifieldCore

@Suite("Device QR payload")
struct QrPayloadTests {
    private let token = String(repeating: "ab", count: 32)

    private func raw(
        version: Int = 1,
        product: String = "smart-water",
        sn: String = "WATER-0001",
        key: String? = nil
    ) -> String {
        let token = key ?? self.token
        return #"{"v":\#(version),"p":"\#(product)","sn":"\#(sn)","key":"\#(token)"}"#
    }

    @Test("Valid device QR content is normalized")
    func validPayload() throws {
        let payload = try #require(QrPayload.parse(raw(key: token.uppercased())))
        #expect(payload.productId == "smart-water")
        #expect(payload.sn == "WATER-0001")
        #expect(payload.mac.isEmpty)
        #expect(payload.token == token)
        #expect(payload.product?.displayName == "宠物饮水舱")
        #expect(payload.product?.category == "饮水")
    }

    @Test("Malformed or unapproved QR content is rejected")
    func invalidPayloads() {
        #expect(QrPayload.parse(raw(version: 2)) == nil)
        #expect(QrPayload.parse(raw(product: "unknown-device")) == nil)
        #expect(QrPayload.parse(raw(product: " smart-water ")) != nil)
        #expect(QrPayload.parse(raw(sn: "abc")) == nil)
        #expect(QrPayload.parse(raw(sn: "water-0001")) == nil)
        #expect(QrPayload.parse(raw(sn: "WATER 0001")) == nil)
        #expect(QrPayload.parse(raw(key: "ab")) == nil)
        #expect(QrPayload.parse(raw(key: String(repeating: "zz", count: 32))) == nil)
        #expect(QrPayload.parse(String(repeating: " ", count: 2049)) == nil)
        #expect(QrPayload.parse("not-json") == nil)
    }

    @Test("Description never exposes the device token")
    func redactedDescription() {
        let payload = QrPayload(
            productId: "smart-water",
            sn: "WATER-0001",
            token: String(repeating: "f", count: 64)
        )
        let description = String(describing: payload)
        #expect(description.contains("WATER-0001"))
        #expect(!description.contains(String(repeating: "f", count: 64)))
        #expect(description.contains("<redacted>"))
        #expect(DeviceProduct.allCases.count == 5)
    }
}
