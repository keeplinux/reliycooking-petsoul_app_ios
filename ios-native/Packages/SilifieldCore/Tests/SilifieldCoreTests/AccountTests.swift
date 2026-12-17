import Testing
@testable import SilifieldCore

@Suite("Account rules")
struct AccountTests {
    @Test("Phone and WeChat identifiers follow the existing form rules")
    func validation() {
        #expect(AccountRules.isValid("13800138000", method: .phone))
        #expect(!AccountRules.isValid("1380013800", method: .phone))
        #expect(!AccountRules.isValid("23800138000", method: .phone))
        #expect(AccountRules.isValid("silifield_demo", method: .wechat))
        #expect(!AccountRules.isValid("1abcdef", method: .wechat))
    }

    @Test("Account identifiers are stable and masked for display")
    func identityAndMasking() {
        #expect(AccountRules.accountID(method: .phone, identifier: " 13800138000 ") == "phone:13800138000")
        #expect(AccountRules.mask(method: .phone, identifier: "13800138000") == "138****8000")
        #expect(AccountRules.mask(method: .wechat, identifier: "silifield_demo") == "si***mo")
        #expect(AccountRules.accountID(method: .demo, identifier: "local") == "demo:local")
    }
}
