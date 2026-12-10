import XCTest

// 开发预览用例：覆盖"草原小样"（阶段 1 美术审阅布局）。
// 构建开关：VITE_PLANET_PREVIEW=1 npm run sync 后签名构建 —— 设置页才会出现"星球预览"入口。
// 默认构建没有入口，本用例跳过并写明原因，不会把默认包判为失败。
final class PlanetPreviewUITests: XCTestCase {
    func testGrasslandSampleThroughPreviewEntry() throws {
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "com.pawlink.petwater")
        app.launch()
        logRunningDevice()
        if app.buttons["登录"].waitForExistence(timeout: 8) { app.buttons["登录"].tap() }
        XCTAssertTrue(app.buttons["母舰"].waitForExistence(timeout: 15))
        app.buttons["母舰"].tap()
        XCTAssertTrue(app.staticTexts["设置"].waitForExistence(timeout: 5))
        let preview = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "星球预览")).firstMatch
        for _ in 0..<3 where !preview.isHittable { app.swipeUp() }
        guard preview.waitForExistence(timeout: 5) else {
            throw XCTSkip("默认构建不带开发预览入口；请执行 VITE_PLANET_PREVIEW=1 npm run sync 后重新签名构建")
        }
        preview.tap()
        // 入口直达全星球布局；切到草原小样要按"返回草原小样"。
        let sample = app.buttons["返回草原小样"]
        XCTAssertTrue(sample.waitForExistence(timeout: 30), "预览入口应先打开全星球布局")
        sample.tap()
        let greet = app.buttons["和猫咪打招呼"]
        XCTAssertTrue(greet.waitForExistence(timeout: 60), "草原小样面板应出现")
        let ready = NSPredicate(format: "enabled == true")
        expectation(for: ready, evaluatedWith: greet)
        waitForExpectations(timeout: 60)
        let overview = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        overview.name = "planet-overview-capacitor"
        overview.lifetime = .keepAlways
        add(overview)
        greet.tap()
        XCTAssertTrue(app.staticTexts["喵～小猫向你打了个招呼。"].waitForExistence(timeout: 5))
        let sideView = app.buttons["斜侧"]
        XCTAssertTrue(sideView.waitForExistence(timeout: 5), "草原小样应提供斜侧机位")
        sideView.tap()
        app.buttons["返回"].tap()
        XCTAssertTrue(app.staticTexts["设置"].waitForExistence(timeout: 5))
    }
}
