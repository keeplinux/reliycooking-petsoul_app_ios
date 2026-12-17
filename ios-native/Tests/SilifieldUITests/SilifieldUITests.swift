import XCTest

@MainActor
final class SilifieldUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    func testWelcomeEntersDemoHome() {
        let app = XCUIApplication()
        app.launchArguments = ["-reset-account"]
        app.launch()

        let enter = app.buttons["welcome.enter"]
        XCTAssertTrue(enter.waitForExistence(timeout: 5))
        enter.tap()

        XCTAssertTrue(app.otherElements["planet.scene"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["home.mothership"].waitForExistence(timeout: 5))
    }

    func testHomeOpensMothershipAndProbe() {
        let app = XCUIApplication()
        app.launchArguments = ["-reset-account", "-demo-account"]
        app.launch()

        XCTAssertTrue(app.buttons["home.mothership"].waitForExistence(timeout: 10))
        app.buttons["home.mothership"].tap()
        XCTAssertTrue(app.navigationBars["母舰"].waitForExistence(timeout: 5))

        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertTrue(app.buttons["home.probe"].waitForExistence(timeout: 5))
        app.buttons["home.probe"].tap()
        XCTAssertTrue(app.navigationBars["探针"].waitForExistence(timeout: 5))
    }

    func testScanScreenOffersPhotoLibraryPath() {
        let app = XCUIApplication()
        app.launchArguments = ["-reset-account", "-demo-account", "-start-route", "scan"]
        app.launch()

        XCTAssertTrue(app.navigationBars["扫码"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["scan.photoLibrary"].waitForExistence(timeout: 5))
    }

    func testMothershipShowsBoundDeviceRecord() {
        let app = XCUIApplication()
        app.launchArguments = [
            "-reset-account",
            "-demo-account",
            "-seed-demo-device",
            "-start-route",
            "mothership",
        ]
        app.launch()

        XCTAssertTrue(app.navigationBars["母舰"].waitForExistence(timeout: 10))
        XCTAssertTrue(
            app.staticTexts["mothership.device.UI-TEST-0001"].waitForExistence(timeout: 5)
        )
        XCTAssertTrue(app.staticTexts["宠物饮水舱"].exists)
        XCTAssertTrue(app.staticTexts["Studio 2.4G"].exists)
        XCTAssertTrue(app.staticTexts["192.0.2.19"].exists)
    }

}
