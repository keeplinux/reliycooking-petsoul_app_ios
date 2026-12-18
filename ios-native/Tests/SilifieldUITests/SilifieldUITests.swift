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

    func testHomeShowsWebPlanetIsland() {
        let app = XCUIApplication()
        app.launchArguments = ["-reset-account", "-demo-account"]
        app.launch()

        let scene = app.otherElements["planet.scene"]
        XCTAssertTrue(scene.waitForExistence(timeout: 10))
        let ready = expectation(
            for: NSPredicate(format: "value == %@", "ready"),
            evaluatedWith: scene
        )
        wait(for: [ready], timeout: 60)
        XCTAssertTrue(app.buttons["home.mothership"].exists)
    }

    func testHomeWebPlanetPickOpensNativeDevice() {
        let app = XCUIApplication()
        app.launchArguments = [
            "-reset-account",
            "-demo-account",
            "-seed-demo-device",
        ]
        app.launch()

        let scene = app.otherElements["planet.scene"]
        XCTAssertTrue(scene.waitForExistence(timeout: 10))
        let ready = expectation(
            for: NSPredicate(format: "value == %@", "ready"),
            evaluatedWith: scene
        )
        wait(for: [ready], timeout: 60)

        // Projected water-station centre measured in the same 402×874 Web viewport.
        scene.coordinate(withNormalizedOffset: CGVector(
            dx: 213.28 / 402.0,
            dy: 359.87 / 874.0
        )).tap()

        XCTAssertTrue(app.navigationBars["局域网控制"].waitForExistence(timeout: 5))
        let unavailable = app.staticTexts["waterControl.unavailable.title"]
        XCTAssertTrue(unavailable.waitForExistence(timeout: 5))
        XCTAssertEqual(unavailable.label, "尚未启用局域网控制")
    }

    func testHomeWebPlanetRemainsReadyAfterNativePage() {
        let app = XCUIApplication()
        app.launchArguments = ["-reset-account", "-demo-account"]
        app.launch()

        let scene = app.otherElements["planet.scene"]
        XCTAssertTrue(scene.waitForExistence(timeout: 10))
        let ready = expectation(
            for: NSPredicate(format: "value == %@", "ready"),
            evaluatedWith: scene
        )
        wait(for: [ready], timeout: 60)

        app.buttons["home.mothership"].tap()
        XCTAssertTrue(app.navigationBars["母舰"].waitForExistence(timeout: 5))
        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertTrue(scene.waitForExistence(timeout: 5))
        XCTAssertEqual(scene.value as? String, "ready")
    }

    func testHomeWebPlanetAcceptsOrbitAndPinch() {
        let app = XCUIApplication()
        app.launchArguments = ["-reset-account", "-demo-account"]
        app.launch()

        let scene = app.otherElements["planet.scene"]
        XCTAssertTrue(scene.waitForExistence(timeout: 10))
        let ready = expectation(
            for: NSPredicate(format: "value == %@", "ready"),
            evaluatedWith: scene
        )
        wait(for: [ready], timeout: 60)

        scene.swipeLeft()
        XCTAssertEqual(scene.value as? String, "ready")
        scene.pinch(withScale: 1.2, velocity: 1.0)
        XCTAssertEqual(scene.value as? String, "ready")
        XCTAssertTrue(app.buttons["home.mothership"].exists)
    }

    func testHomeWebPlanetSurvivesBackgroundAndForeground() {
        let app = XCUIApplication()
        app.launchArguments = ["-reset-account", "-demo-account"]
        app.launch()

        let scene = app.otherElements["planet.scene"]
        XCTAssertTrue(scene.waitForExistence(timeout: 10))
        let ready = expectation(
            for: NSPredicate(format: "value == %@", "ready"),
            evaluatedWith: scene
        )
        wait(for: [ready], timeout: 60)

        XCUIDevice.shared.press(.home)
        sleep(2)
        app.activate()

        XCTAssertTrue(scene.waitForExistence(timeout: 15))
        let readyAgain = expectation(
            for: NSPredicate(format: "value == %@", "ready"),
            evaluatedWith: scene
        )
        wait(for: [readyAgain], timeout: 20)
        XCTAssertTrue(app.buttons["home.mothership"].exists)
    }

    func testHomeWebPlanetShowsFailureAndRetries() {
        let app = XCUIApplication()
        app.launchArguments = [
            "-reset-account",
            "-demo-account",
            "-planet-web-fail-once",
        ]
        app.launch()

        let scene = app.otherElements["planet.scene"]
        XCTAssertTrue(scene.waitForExistence(timeout: 10))
        let failed = expectation(
            for: NSPredicate(format: "value == %@", "error"),
            evaluatedWith: scene
        )
        wait(for: [failed], timeout: 10)

        let heading = app.staticTexts["Web 3D 星球没有加载成功"]
        XCTAssertTrue(heading.waitForExistence(timeout: 5))
        let retry = app.buttons["重新载入"]
        XCTAssertTrue(retry.waitForExistence(timeout: 5))
        retry.tap()

        let ready = expectation(
            for: NSPredicate(format: "value == %@", "ready"),
            evaluatedWith: scene
        )
        wait(for: [ready], timeout: 60)
        XCTAssertTrue(app.buttons["home.mothership"].exists)
    }

    func testHomeWebPlanetPickOpensNativeCat() throws {
        let app = XCUIApplication()
        app.launchArguments = [
            "-reset-account",
            "-demo-account",
            "-seed-demo-cat",
            "-planet-cat-pick",
        ]
        app.launch()

        let scene = app.otherElements["planet.scene"]
        XCTAssertTrue(scene.waitForExistence(timeout: 10))
        let ready = expectation(
            for: NSPredicate(format: "value == %@", "ready"),
            evaluatedWith: scene
        )
        wait(for: [ready], timeout: 60)

        let probe = app.otherElements["planet.catPick"]
        XCTAssertTrue(probe.waitForExistence(timeout: 30))
        let profile = app.navigationBars["猫咪档案"]
        let chrome = [
            app.buttons["home.probe"],
            app.buttons["home.mothership"],
            app.buttons["home.scan"],
        ]
        var opened = false
        var taps = 0
        // The cat keeps walking around the water station, and grass or the
        // station itself often sits in front of it. The probe only reports a
        // point whose pick ray lands on the cat right now, so tap it as soon as
        // it shows up and retry while the point stays clear of the native
        // chrome that floats above the island.
        let deadline = Date().addingTimeInterval(120)
        while !opened, taps < 20, Date() < deadline {
            if !probe.exists {
                backOutOfNativePage(app, scene: scene)
                Thread.sleep(forTimeInterval: 0.3)
                continue
            }
            guard let value = probe.value as? String else {
                Thread.sleep(forTimeInterval: 0.3)
                continue
            }
            let parts = value.split(separator: ",")
            guard parts.count == 2,
                  let x = Double(parts[0]),
                  let y = Double(parts[1]),
                  (0.02...0.98).contains(x),
                  (0.02...0.98).contains(y)
            else {
                Thread.sleep(forTimeInterval: 0.3)
                continue
            }
            let point = CGPoint(
                x: scene.frame.minX + x * scene.frame.width,
                y: scene.frame.minY + y * scene.frame.height
            )
            let covered = chrome.contains { button in
                button.exists && button.frame.insetBy(dx: -12, dy: -12).contains(point)
            }
            if covered {
                Thread.sleep(forTimeInterval: 0.2)
                continue
            }
            XCTContext.runActivity(named: "tap cat at \(x), \(y)") { _ in }
            scene.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)).tap()
            taps += 1
            opened = profile.waitForExistence(timeout: 3)
            if !opened {
                backOutOfNativePage(app, scene: scene)
            }
        }
        XCTAssertTrue(opened, "点击星球上的猫没有打开原生猫咪档案")
        XCTAssertTrue(app.staticTexts["catStudio.preview.name"].waitForExistence(timeout: 5))
    }

    /// Leaves any native page the island pushed on top of itself, so the next
    /// tap reaches the Web 3D scene again.
    private func backOutOfNativePage(_ app: XCUIApplication, scene: XCUIElement) {
        let bar = app.navigationBars.firstMatch
        guard bar.exists, bar.buttons.count > 0 else { return }
        bar.buttons.element(boundBy: 0).tap()
        _ = scene.waitForExistence(timeout: 5)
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
        XCTAssertTrue(app.staticTexts["192.168.1.19"].exists)
    }

    func testMothershipOpensWaterControlAndExplainsMissingCredential() {
        let app = XCUIApplication()
        app.launchArguments = [
            "-reset-account",
            "-demo-account",
            "-seed-demo-device",
            "-start-route",
            "mothership",
        ]
        app.launch()

        let open = app.buttons["mothership.device.open.UI-TEST-0001"]
        XCTAssertTrue(open.waitForExistence(timeout: 10))
        open.tap()

        XCTAssertTrue(app.navigationBars["局域网控制"].waitForExistence(timeout: 5))
        let title = app.staticTexts["waterControl.unavailable.title"]
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        XCTAssertEqual(title.label, "尚未启用局域网控制")
        XCTAssertTrue(app.buttons["waterControl.rescan"].exists)
        XCTAssertTrue(app.buttons["waterControl.recheck"].exists)
    }

    func testWaterControlPreviewShowsStateAndAcceptsFlowToggle() {
        let app = XCUIApplication()
        app.launchArguments = [
            "-reset-account",
            "-demo-account",
            "-seed-demo-device",
            "-start-route",
            "mothership",
            "-lan-preview",
        ]
        app.launch()

        let open = app.buttons["mothership.device.open.UI-TEST-0001"]
        XCTAssertTrue(open.waitForExistence(timeout: 10))
        open.tap()

        XCTAssertTrue(app.navigationBars["局域网控制"].waitForExistence(timeout: 5))
        let previewTitle = app.staticTexts["waterControl.preview.title"]
        XCTAssertTrue(previewTitle.waitForExistence(timeout: 5))
        XCTAssertEqual(previewTitle.label, "界面预览")

        XCTAssertTrue(app.buttons["waterControl.pump10"].waitForExistence(timeout: 5))
        XCTAssertTrue(
            app.staticTexts["waterControl.insights.readings"].waitForExistence(timeout: 5)
        )
        let flow = app.buttons["waterControl.flow"]
        XCTAssertTrue(flow.exists)
        XCTAssertEqual(flow.label, "关闭流动水")
        flow.tap()

        let toggled = expectation(
            for: NSPredicate(format: "label == %@", "打开流动水"),
            evaluatedWith: app.buttons["waterControl.flow"]
        )
        wait(for: [toggled], timeout: 5)

        let red = app.buttons["waterControl.light.red"]
        XCTAssertTrue(red.exists)
        red.tap()
        let redSelected = expectation(
            for: NSPredicate(format: "value == %@", "已选中"),
            evaluatedWith: app.buttons["waterControl.light.red"]
        )
        wait(for: [redSelected], timeout: 5)
    }

    func testWaterControlPreviewCapturesSamplePhoto() {
        let app = XCUIApplication()
        app.launchArguments = [
            "-reset-account",
            "-demo-account",
            "-seed-demo-device",
            "-start-route",
            "mothership",
            "-lan-preview",
        ]
        app.launch()

        let open = app.buttons["mothership.device.open.UI-TEST-0001"]
        XCTAssertTrue(open.waitForExistence(timeout: 10))
        open.tap()

        XCTAssertTrue(app.navigationBars["局域网控制"].waitForExistence(timeout: 5))
        let photoEntry = app.buttons["waterControl.photos"]
        XCTAssertTrue(photoEntry.waitForExistence(timeout: 5))
        for _ in 0..<8 where !photoEntry.isHittable {
            app.swipeUp()
        }
        XCTAssertTrue(photoEntry.isHittable)
        Thread.sleep(forTimeInterval: 0.5)
        photoEntry.tap()

        let capture = app.buttons["waterPhoto.capture"]
        XCTAssertTrue(capture.waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["waterPhoto.preview.title"].exists)
        XCTAssertTrue(app.buttons["waterPhoto.item.99"].waitForExistence(timeout: 5))
        capture.tap()

        let image = app.images["waterPhoto.image"]
        XCTAssertTrue(image.waitForExistence(timeout: 5))
        XCTAssertEqual(image.label, "饮水舱监控照片")

        app.buttons["waterPhoto.close"].tap()
        XCTAssertTrue(app.navigationBars["局域网控制"].waitForExistence(timeout: 5))
    }

    func testWaterControlPreviewOpensPhotoFromDeviceList() {
        let app = XCUIApplication()
        app.launchArguments = [
            "-reset-account",
            "-demo-account",
            "-seed-demo-device",
            "-start-route",
            "mothership",
            "-lan-preview",
        ]
        app.launch()

        let open = app.buttons["mothership.device.open.UI-TEST-0001"]
        XCTAssertTrue(open.waitForExistence(timeout: 10))
        open.tap()

        XCTAssertTrue(app.navigationBars["局域网控制"].waitForExistence(timeout: 5))
        let photoEntry = app.buttons["waterControl.photos"]
        XCTAssertTrue(photoEntry.waitForExistence(timeout: 5))
        for _ in 0..<8 where !photoEntry.isHittable {
            app.swipeUp()
        }
        XCTAssertTrue(photoEntry.isHittable)
        Thread.sleep(forTimeInterval: 0.5)
        photoEntry.tap()

        let item = app.buttons["waterPhoto.item.99"]
        XCTAssertTrue(item.waitForExistence(timeout: 5))
        item.tap()

        let image = app.images["waterPhoto.image"]
        XCTAssertTrue(image.waitForExistence(timeout: 5))
        XCTAssertEqual(image.label, "饮水舱监控照片")
    }

    func testCatStudioCreatesAndPersistsCompanion() {
        let app = XCUIApplication()
        app.launchArguments = [
            "-reset-account",
            "-demo-account",
            "-start-route",
            "mothership",
        ]
        app.launch()

        let add = app.buttons["mothership.pets.emptyAdd"]
        XCTAssertTrue(add.waitForExistence(timeout: 10))
        add.tap()
        XCTAssertTrue(app.navigationBars["迎接新伙伴"].waitForExistence(timeout: 5))

        let nameField = app.textFields["catStudio.name"]
        XCTAssertTrue(nameField.waitForExistence(timeout: 5))
        nameField.tap()
        nameField.typeText("Mochi")

        let tuxedo = app.buttons["catStudio.coat.tuxedo"]
        XCTAssertTrue(tuxedo.waitForExistence(timeout: 5))
        for _ in 0..<3 where !tuxedo.isHittable {
            app.swipeUp()
        }
        tuxedo.tap()
        XCTAssertEqual(app.staticTexts["catStudio.preview.name"].label, "Mochi")
        XCTAssertEqual(tuxedo.value as? String, "已选中")

        let save = app.buttons["catStudio.save"]
        XCTAssertTrue(save.isEnabled)
        save.tap()

        XCTAssertTrue(app.navigationBars["母舰"].waitForExistence(timeout: 5))
        let count = app.staticTexts["mothership.pets.count"]
        XCTAssertTrue(count.waitForExistence(timeout: 5))
        XCTAssertEqual(count.label, "1")
        let companion = app.buttons.matching(
            NSPredicate(format: "label CONTAINS %@", "Mochi")
        ).firstMatch
        XCTAssertTrue(companion.waitForExistence(timeout: 5))

        app.terminate()
        app.launchArguments = ["-demo-account", "-start-route", "mothership"]
        app.launch()
        XCTAssertTrue(app.staticTexts["mothership.pets.count"].waitForExistence(timeout: 10))
        XCTAssertEqual(app.staticTexts["mothership.pets.count"].label, "1")
        XCTAssertTrue(
            app.buttons.matching(
                NSPredicate(format: "label CONTAINS %@", "Mochi")
            ).firstMatch.waitForExistence(timeout: 5)
        )
    }

}
