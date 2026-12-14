import XCTest

// devicectl 已在同一台 iPhone 上打开指定测试地址，测试只读取公开的探针响应。
final class BrowserProbe: XCTestCase {
    private func verify(_ status: String) {
        #if targetEnvironment(simulator)
        XCTFail("必须使用 iPhone 真机")
        #else
        let browser = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        XCTAssertTrue(browser.wait(for: .runningForeground, timeout: 6))
        let match = NSPredicate(format: "label CONTAINS 'petsoul-stage' AND label CONTAINS %@ AND label CONTAINS 'version'", status)
        XCTAssertTrue(browser.webViews.staticTexts.matching(match).firstMatch.waitForExistence(timeout: 8))
        #endif
    }

    func testReady() { verify("ready") }
    func testLive() { verify("live") }
}
