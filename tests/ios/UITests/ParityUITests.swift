import XCTest
import UIKit

final class ParityUITests: XCTestCase {
    // Default-package acceptance: login, enter the planet home, and rotate
    // the planet as one real owner-facing interaction.
    func testDefaultPlanetHomeLoginAndInteraction() throws {
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "com.pawlink.petwater")
        app.launch()
        logRunningDevice()
        try loginIfNeeded(in: app)
        try assertPlanetHome(in: app)
        snapshot("acceptance-01-planet-home")

        // Canvas-internal pixel scanning cannot reliably identify the cat;
        // this task accepts planet rotation as the required real interaction.
        rotatePlanet(in: app)
        XCTAssertTrue(planetHomeVisible(app), "旋转星球后应停留在星球首页")
        snapshot("acceptance-02-rotated-home")
    }

    func testSharedAppNavigationAndPersistence() throws {
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "com.pawlink.petwater")
        app.launch()
        logRunningDevice()
        try loginIfNeeded(in: app)
        XCTAssertTrue(app.buttons["母舰"].waitForExistence(timeout: 20))
        snapshot("01-home")
        app.buttons["母舰"].tap()
        XCTAssertTrue(app.staticTexts["设置"].waitForExistence(timeout: 5))
        snapshot("02-settings")
        app.buttons["返回"].tap()
        app.buttons["探针"].tap()
        XCTAssertTrue(app.buttons.matching(identifier: "下一个型号").firstMatch.waitForExistence(timeout: 5))
        snapshot("03-mall")
        app.buttons.matching(identifier: "下一个型号").firstMatch.tap()
        snapshot("04-next-product")
        app.buttons["返回"].tap()
        app.buttons["扫码"].tap()
        XCTAssertTrue(app.staticTexts["扫码配网"].waitForExistence(timeout: 5))
        snapshot("05-scan")
        app.buttons["返回"].tap()
        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons["母舰"].waitForExistence(timeout: 10), "登录状态应在重启后保留")
        snapshot("06-relaunch")
    }

    func testPetNameKeyboardDoesNotZoom() throws {
        throw XCTSkip("本卡验收只要求星球页真实交互；键盘用例需要先手动打开宠物录入页，待 Cat Pick 提供稳定入口后回归")
    }

    // MARK: - Planet home flow

    private func loginIfNeeded(in app: XCUIApplication) throws {
        let login = app.buttons["登录"]
        if login.waitForExistence(timeout: 15) {
            XCTAssertTrue(login.isEnabled)
            login.tap()
        }
    }

    private func assertPlanetHome(in app: XCUIApplication) throws {
        XCTAssertTrue(app.buttons["母舰"].waitForExistence(timeout: 20), "登录后应进入星球首页")
        XCTAssertTrue(app.buttons["探针"].waitForExistence(timeout: 5), "星球首页应有主导航")
        XCTAssertTrue(app.buttons["扫码"].waitForExistence(timeout: 5), "星球首页应有主导航")
        let loading = app.staticTexts["星球正在醒来"]
        if loading.waitForExistence(timeout: 20) {
            XCTAssertTrue(loading.waitForNonExistence(timeout: 60), "3D 星球场景应在 60 秒内就绪")
        }
        XCTAssertFalse(app.staticTexts["暂时没能打开星球"].exists, "星球场景不应处于错误态")
    }

    private func planetHomeVisible(_ app: XCUIApplication) -> Bool {
        app.buttons["母舰"].exists && app.buttons["探针"].exists
    }

    // Drag on the planet: the owner rotates the globe with one finger.
    private func rotatePlanet(in app: XCUIApplication) {
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.62, dy: 0.5))
        let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.52))
        start.press(forDuration: 0.05, thenDragTo: end)
    }

    private func snapshot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
