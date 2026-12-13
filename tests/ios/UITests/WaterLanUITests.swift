import XCTest

// 只读取已绑定的饮水舱，不自动配网或改变水泵、阀门和灯光。
final class WaterLanUITests: XCTestCase {
    func testBoundWaterReconnectsAndRefreshes() throws {
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "com.pawlink.petwater")
        app.launch()
        guard app.buttons["母舰"].waitForExistence(timeout: 15) else {
            throw XCTSkip("需要已登录且已绑定饮水舱的测试账号")
        }
        app.buttons["母舰"].tap()
        XCTAssertTrue(app.buttons["添加设备"].waitForExistence(timeout: 8))
        let device = app.buttons["设备详情 宠物饮水舱"].firstMatch
        guard device.exists && app.staticTexts["已配网"].exists else {
            throw XCTSkip("需要同一局域网中已绑定的饮水舱")
        }
        device.tap()
        guard app.staticTexts["饮水舱控制"].waitForExistence(timeout: 4) else {
            throw XCTSkip("首台饮水舱尚未绑定")
        }
        let online = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Wi-Fi 局域网在线")).firstMatch
        XCTAssertTrue(online.waitForExistence(timeout: 14), "局域网未取得状态回执")
        let stamp = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "无需蓝牙")).firstMatch
        XCTAssertTrue(stamp.waitForExistence(timeout: 4))
        let before = stamp.label
        let changed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label != %@", before), object: stamp)
        XCTAssertEqual(XCTWaiter.wait(for: [changed], timeout: 10), .completed, "运行秒数未更新")
        XCTAssertTrue(online.exists)
        let blue = app.descendants(matching: .any).matching(identifier: "蓝").firstMatch
        XCTAssertTrue(blue.waitForExistence(timeout: 5))
        XCTAssertTrue(blue.isEnabled)
    }
}
