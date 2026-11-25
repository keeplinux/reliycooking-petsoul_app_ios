import XCTest

final class PlanetPreviewUITests: XCTestCase {
    func testPreviewLoadsInsideCapacitorAndReturns() {
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "com.pawlink.petwater")
        app.launch()
        if app.buttons["登录"].waitForExistence(timeout: 8) { app.buttons["登录"].tap() }
        XCTAssertTrue(app.buttons["母舰"].waitForExistence(timeout: 15))
        app.buttons["母舰"].tap()
        let preview = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "星球预览")).firstMatch
        for _ in 0..<3 where !preview.isHittable { app.swipeUp() }
        XCTAssertTrue(preview.waitForExistence(timeout: 5))
        preview.tap()
        let greet = app.buttons["和猫咪打招呼"]
        XCTAssertTrue(greet.waitForExistence(timeout: 30))
        let ready = NSPredicate(format: "enabled == true")
        expectation(for: ready, evaluatedWith: greet)
        waitForExpectations(timeout: 30)
        let overview = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        overview.name = "planet-overview-capacitor"
        overview.lifetime = .keepAlways
        add(overview)
        greet.tap()
        XCTAssertTrue(app.staticTexts["喵～小猫向你打了个招呼。"].waitForExistence(timeout: 5))
        app.buttons["近景"].tap()
        app.buttons["返回"].tap()
        XCTAssertTrue(app.staticTexts["设置"].waitForExistence(timeout: 5))
    }
}
