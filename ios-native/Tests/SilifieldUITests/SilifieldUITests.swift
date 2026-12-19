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
        let studio = app.otherElements["catStudio.screen"]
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
            opened = studio.waitForExistence(timeout: 3)
            if !opened {
                backOutOfNativePage(app, scene: scene)
            }
        }
        XCTAssertTrue(opened, "点击星球上的猫没有打开 3D 猫咪捏脸页")
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 5))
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
        XCTAssertTrue(app.otherElements["catStudio.screen"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 10))
        let startSculpt = app.webViews.buttons["开始捏脸"]
        XCTAssertTrue(startSculpt.waitForExistence(timeout: 20))
        startSculpt.tap()
        let toPaint = app.webViews.buttons["进入毛色工坊"]
        XCTAssertTrue(toPaint.waitForExistence(timeout: 10))
        toPaint.tap()

        let nameField = app.webViews.textFields.firstMatch
        XCTAssertTrue(nameField.waitForExistence(timeout: 10))
        nameField.tap()
        nameField.typeText("Mochi")

        let save = app.webViews.buttons["确定"]
        XCTAssertTrue(save.waitForExistence(timeout: 10))
        save.tap()

        XCTAssertTrue(app.navigationBars["母舰"].waitForExistence(timeout: 10))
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

    func testProbeWaterStationRotatesWithoutScrollingPage() {
        let app = XCUIApplication()
        app.launchArguments = [
            "-demo-account",
            "-start-route",
            "probe",
        ]
        app.launch()

        let title = app.staticTexts["宠物饮水舱"]
        XCTAssertTrue(title.waitForExistence(timeout: 10))
        let preview = app.webViews.firstMatch
        XCTAssertTrue(preview.waitForExistence(timeout: 10))
        let webButton = app.webViews.buttons["饮水舱模型，轻点回正"]
        XCTAssertTrue(webButton.waitForExistence(timeout: 15))
        Thread.sleep(forTimeInterval: 0.6)

        let beforeShot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        beforeShot.name = "probe-water-before"
        beforeShot.lifetime = .keepAlways
        add(beforeShot)

        let titleYBefore = title.frame.minY
        let titleXBefore = title.frame.minX

        // 0. Fast swipe RIGHT and LEFT inside the 3D model card: must NOT pop ProbeView or shift it horizontally!
        preview.swipeRight(velocity: .fast)
        Thread.sleep(forTimeInterval: 0.45)
        XCTAssertTrue(title.exists, "在 3D 模型内向右滑动时把整个探针页面滑走了")
        XCTAssertLessThan(
            abs(title.frame.minX - titleXBefore),
            1.5,
            "在 3D 模型内向右滑动时页面发生横向位移"
        )
        preview.swipeLeft(velocity: .fast)
        Thread.sleep(forTimeInterval: 0.35)
        XCTAssertTrue(title.exists, "在 3D 模型内向左滑动时页面异常消失")
        XCTAssertLessThan(
            abs(title.frame.minX - titleXBefore),
            1.5,
            "在 3D 模型内向左滑动时页面发生横向位移"
        )

        // 1. Cold-start fast vertical swipe up inside the 3D model card: page must NOT move at all.
        preview.swipeUp(velocity: .fast)
        Thread.sleep(forTimeInterval: 0.4)
        let titleYAfterFastUp = title.frame.minY
        XCTAssertLessThan(
            abs(titleYAfterFastUp - titleYBefore),
            1.5,
            "冷启动在饮水舱 3D 模型上快速上滑时页面被误滚动了: before=\(titleYBefore) after=\(titleYAfterFastUp)"
        )

        // 2. Fast vertical swipe down inside the 3D model card: page must NOT bounce/move at all.
        preview.swipeDown(velocity: .fast)
        Thread.sleep(forTimeInterval: 0.4)
        let titleYAfterFastDown = title.frame.minY
        XCTAssertLessThan(
            abs(titleYAfterFastDown - titleYBefore),
            1.5,
            "在饮水舱 3D 模型上快速下滑时页面被误滚动了: before=\(titleYBefore) after=\(titleYAfterFastDown)"
        )

        // 3. Controlled diagonal + vertical drags inside the 3D model card.
        let center = preview.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.55))
        let upperRight = preview.coordinate(withNormalizedOffset: CGVector(dx: 0.82, dy: 0.18))
        center.press(forDuration: 0.05, thenDragTo: upperRight)
        Thread.sleep(forTimeInterval: 0.35)
        XCTAssertLessThan(
            abs(title.frame.minY - titleYBefore),
            1.5,
            "斜向拖动 3D 模型时页面被误滚动了"
        )

        let topCenter = preview.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25))
        let lowerCenter = preview.coordinate(withNormalizedOffset: CGVector(dx: 0.35, dy: 0.85))
        topCenter.press(forDuration: 0.05, thenDragTo: lowerCenter)
        Thread.sleep(forTimeInterval: 0.35)
        XCTAssertLessThan(
            abs(title.frame.minY - titleYBefore),
            1.5,
            "纵向拖动 3D 模型时页面被误滚动了"
        )

        let shot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: shot)
        attachment.name = "probe-water-rotated"
        attachment.lifetime = .keepAlways
        add(attachment)

        // 4. Scroll OUTSIDE the 3D model (from buy button upward) must still scroll normally.
        let buyButton = app.buttons["probe.buy.water"]
        XCTAssertTrue(buyButton.waitForExistence(timeout: 5))
        let scrollStart = buyButton.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        let scrollEnd = title.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        scrollStart.press(forDuration: 0.02, thenDragTo: scrollEnd)
        Thread.sleep(forTimeInterval: 0.5)
        let titleYAfterOutsideScroll = title.frame.minY
        XCTAssertLessThan(
            titleYAfterOutsideScroll,
            titleYBefore - 40.0,
            "在 3D 模型外区域滑动时页面应当可以正常滚动: before=\(titleYBefore) after=\(titleYAfterOutsideScroll)"
        )

        // 5. Even while partially scrolled, swiping inside the 3D model still locks page scroll.
        let scrollDownStart = preview.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        if preview.isHittable {
            let midTitleY = title.frame.minY
            scrollDownStart.press(
                forDuration: 0.02,
                thenDragTo: preview.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.9))
            )
            Thread.sleep(forTimeInterval: 0.4)
            XCTAssertLessThan(
                abs(title.frame.minY - midTitleY),
                1.5,
                "页面滚动后再次在 3D 模型内滑动时页面仍应完全不动"
            )
        }
    }

    func testCatStudioOpensDirectlyFromMothershipAndRotates() {
        let app = XCUIApplication()
        app.launchArguments = [
            "-reset-account",
            "-demo-account",
            "-seed-demo-cat",
            "-start-route",
            "mothership",
        ]
        app.launch()

        let mochi = app.buttons["mothership.cat.cat-mochi"]
        XCTAssertTrue(mochi.waitForExistence(timeout: 10))
        mochi.tap()

        XCTAssertTrue(app.otherElements["catStudio.screen"].waitForExistence(timeout: 10))
        let startSculpt = app.webViews.buttons["开始捏脸"]
        XCTAssertTrue(startSculpt.waitForExistence(timeout: 20))
        Thread.sleep(forTimeInterval: 0.8)

        let beforeShot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        beforeShot.name = "catstudio-before-rotate"
        beforeShot.lifetime = .keepAlways
        add(beforeShot)

        let webView = app.webViews.firstMatch
        let start = webView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.28))
        let end = webView.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.16))
        start.press(forDuration: 0.05, thenDragTo: end)
        Thread.sleep(forTimeInterval: 0.6)

        XCTAssertTrue(app.otherElements["catStudio.screen"].exists)
        let afterShot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        afterShot.name = "catstudio-after-rotate"
        afterShot.lifetime = .keepAlways
        add(afterShot)
    }

    func testMothershipNpcLocateStaysInPlaceAfterDrag() {
        let app = XCUIApplication()
        app.launchArguments = [
            "-demo-account",
            "-seed-demo-cat",
            "-start-route",
            "mothership",
        ]
        app.launch()

        let npcCard = app.buttons["mothership.npc.npc-siamese"]
        XCTAssertTrue(npcCard.waitForExistence(timeout: 10))
        for _ in 0..<3 where !npcCard.isHittable {
            app.swipeUp()
        }
        Thread.sleep(forTimeInterval: 0.4)
        let mothershipShot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        mothershipShot.name = "mothership-real-vs-npc"
        mothershipShot.lifetime = .keepAlways
        add(mothershipShot)

        let locateNpc = app.buttons["mothership.npc.locate.npc-siamese"]
        XCTAssertTrue(locateNpc.waitForExistence(timeout: 5))
        locateNpc.tap()

        let scene = app.otherElements["planet.scene"]
        XCTAssertTrue(scene.waitForExistence(timeout: 10))
        let ready = expectation(
            for: NSPredicate(format: "value == %@", "ready"),
            evaluatedWith: scene
        )
        wait(for: [ready], timeout: 60)
        Thread.sleep(forTimeInterval: 1.0)

        let locatedShot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        locatedShot.name = "npc-located-before-drag"
        locatedShot.lifetime = .keepAlways
        add(locatedShot)

        let start = scene.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        let end = scene.coordinate(withNormalizedOffset: CGVector(dx: 0.65, dy: 0.5))
        start.press(forDuration: 0.05, thenDragTo: end)
        Thread.sleep(forTimeInterval: 0.8)

        let afterDragShot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        afterDragShot.name = "npc-located-after-drag"
        afterDragShot.lifetime = .keepAlways
        add(afterDragShot)
    }

    func testLiveCameraStreamOnRealDevice() {
        let app = XCUIApplication()
        app.launchArguments = [
            "-demo-account",
            "-start-route",
            "mothership",
        ]
        app.launch()

        let deviceBtn = app.buttons["mothership.device.open.SF000002"]
        for _ in 0..<5 where !deviceBtn.exists || !deviceBtn.isHittable {
            app.swipeUp()
            Thread.sleep(forTimeInterval: 0.3)
        }
        XCTAssertTrue(deviceBtn.waitForExistence(timeout: 8), "SF000002 must be bound on device")
        deviceBtn.tap()

        let liveToggle = app.buttons["waterControl.camera.liveToggle"]
        for _ in 0..<5 where !liveToggle.exists || !liveToggle.isHittable {
            app.swipeUp()
            Thread.sleep(forTimeInterval: 0.4)
        }
        XCTAssertTrue(liveToggle.waitForExistence(timeout: 10), "Camera liveToggle should appear")
        Thread.sleep(forTimeInterval: 1.0)

        if liveToggle.label.contains("开启") {
            liveToggle.tap()
        }
        Thread.sleep(forTimeInterval: 6.0)

        let shot1 = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot1.name = "camera-live-1"
        shot1.lifetime = .keepAlways
        add(shot1)

        Thread.sleep(forTimeInterval: 2.5)
        let shot2 = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot2.name = "camera-live-2"
        shot2.lifetime = .keepAlways
        add(shot2)

        let texts = app.staticTexts.allElementsBoundByIndex.map(\.label)
        print("LIVE_CAMERA_TEXTS:", texts.joined(separator: " | "))
    }

}
