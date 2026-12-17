import Testing
@testable import SilifieldCore

@Suite("WiFi credential rules")
struct WifiRulesTests {
    @Test("SSID and password limits follow the firmware UTF-8 rules")
    func credentialLimits() {
        #expect(WifiRules.issue(ssid: "Home 2.4G", password: "12345678") == nil)
        #expect(WifiRules.issue(ssid: "  Home  ", password: "12345678") == nil)
        #expect(WifiRules.issue(ssid: "", password: "12345678") != nil)
        #expect(WifiRules.issue(ssid: "   ", password: "12345678") != nil)
        #expect(WifiRules.issue(ssid: "a\u{0}b", password: "12345678") != nil)
        #expect(WifiRules.issue(ssid: String(repeating: "a", count: 33), password: "12345678") != nil)
        #expect(WifiRules.issue(ssid: String(repeating: "网", count: 11), password: "12345678") != nil)
        #expect(WifiRules.issue(ssid: "Home", password: "1234567") != nil)
        #expect(WifiRules.issue(ssid: "Home", password: String(repeating: "a", count: 64)) != nil)
        #expect(WifiRules.issue(ssid: "Home", password: "a\u{0}bcdefgh") != nil)
        #expect(WifiRules.issue(ssid: "Home", password: String(repeating: "密", count: 22)) != nil)
    }

    @Test("A 5GHz suffix is only a hint")
    func fiveGHzHint() {
        #expect(WifiRules.isFiveGHzHint("Home-5G"))
        #expect(WifiRules.isFiveGHzHint("home 5ghz "))
        #expect(!WifiRules.isFiveGHzHint("Home-2.4G"))
        #expect(WifiRules.isFiveGHzHint("5G"))
    }
}
