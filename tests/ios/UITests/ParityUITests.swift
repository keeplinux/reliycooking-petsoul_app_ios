import XCTest
import UIKit

final class ParityUITests: XCTestCase {
    // Default-package acceptance: login, enter the planet home, one real
    // interaction. The interaction chain follows the owner: rotate the planet,
    // then tap the cat to reach the pet capture form and go back home.
    func testDefaultPlanetHomeLoginAndInteraction() throws {
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "com.pawlink.petwater")
        app.launch()
        logRunningDevice()
        try loginIfNeeded(in: app)
        try assertPlanetHome(in: app)
        snapshot("acceptance-01-planet-home")

        // Real interaction 1: one-finger drag rotates the planet.
        rotatePlanet(in: app)
        XCTAssertTrue(planetHomeVisible(app), "旋转星球后应停留在星球首页")

        // Real interaction 2: tap the cat on the planet, reach the pet capture form.
        try openPetCaptureForm(in: app, allowSkip: false)
        XCTAssertTrue(app.textFields["比如：咪咪"].waitForExistence(timeout: 8), "点猫后应能进入宠物录入表单")
        snapshot("acceptance-02-pet-form")

        app.buttons["返回"].tap()
        XCTAssertTrue(app.buttons["母舰"].waitForExistence(timeout: 10), "返回后应回到星球首页")
        snapshot("acceptance-03-back-home")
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
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: "com.pawlink.petwater")
        app.launch()
        logRunningDevice()
        try loginIfNeeded(in: app)
        XCTAssertTrue(app.buttons["母舰"].waitForExistence(timeout: 20))
        snapshot("keyboard-home")
        try openPetCaptureForm(in: app, allowSkip: true)
        let name = app.textFields["比如：咪咪"]
        XCTAssertTrue(name.waitForExistence(timeout: 8))
        for _ in 0..<3 where !name.isHittable { app.swipeUp() }
        let existing = name.value as? String ?? ""
        let originalName = existing == "比如：咪咪" ? "" : existing
        let originalWidth = name.frame.width
        XCTAssertGreaterThan(originalWidth, 0)
        for round in 1...2 {
            name.tap()
            XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
            for _ in 0..<2 where name.frame.maxY > app.keyboards.firstMatch.frame.minY {
                app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.4)).press(forDuration: 0.05,
                    thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.15)))
            }
            snapshot("keyboard-before-typing-\(round)")
            name.tap()
            app.typeText("Nuomi")
            XCTAssertEqual(name.frame.width, originalWidth, accuracy: 2, "输入不能触发页面放大")
            XCTAssertGreaterThanOrEqual(name.frame.minX, -1)
            XCTAssertLessThanOrEqual(name.frame.maxX, app.frame.width + 1)
            snapshot("keyboard-visible-\(round)")
            // Restore the owner's draft before leaving the form.
            let currentName = name.value as? String ?? ""
            name.tap()
            if !currentName.isEmpty { app.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: currentName.count)) }
            if !originalName.isEmpty { app.typeText(originalName) }
            let done = app.keyboards.buttons.matching(NSPredicate(format: "label IN %@", ["Done", "done", "完成", "Return", "return"])).firstMatch
            XCTAssertTrue(done.waitForExistence(timeout: 5))
            done.tap()
            XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))
            XCTAssertEqual(name.frame.width, originalWidth, accuracy: 2)
            snapshot("keyboard-dismissed-\(round)")
        }
        let submit = app.buttons["上传并开始构建"]
        for _ in 0..<3 where submit.frame.maxY > app.frame.maxY { app.swipeUp() }
        XCTAssertGreaterThan(submit.frame.height, 0)
        XCTAssertGreaterThanOrEqual(submit.frame.minY, 0)
        XCTAssertLessThanOrEqual(submit.frame.maxY, app.frame.maxY, "关闭键盘后提交按钮必须能正常滚动到达")
        XCTAssertLessThanOrEqual(submit.frame.maxX, app.frame.width + 1)
        app.buttons["返回"].tap()
    }

    // MARK: - Planet home and capture flow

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

    // Reaches the pet capture form the way the owner does: tap the cat on the
    // planet, continue through the partner panel or the pet profile.
    private func openPetCaptureForm(in app: XCUIApplication, allowSkip: Bool) throws {
        var catSeen = false
        for _ in 0..<8 {
            if app.textFields["比如：咪咪"].waitForExistence(timeout: 1) { return }
            // Normalize whatever opened to the capture form: the partner panel
            // on clean data shows 录入宠物, a pet profile shows 添加新宠物.
            if app.buttons["录入宠物"].exists { app.buttons["录入宠物"].tap(); continue }
            if app.buttons["添加新宠物"].exists { app.buttons["添加新宠物"].tap(); continue }
            // A signed-in account that already has pets opens the panel with pet
            // rows and no 录入宠物 button; close it and pick the cat again.
            if app.buttons["关闭伙伴面板"].exists { app.buttons["关闭伙伴面板"].tap(); continue }
            if !planetHomeVisible(app) {
                if app.buttons["返回"].exists { app.buttons["返回"].tap() }
                continue
            }
            // The 3D cat moves and the owner can rotate the planet; a fixed tap misses it.
            guard let point = defaultCatPoint() else {
                rotatePlanet(in: app)
                continue
            }
            catSeen = true
            app.coordinate(withNormalizedOffset: CGVector(dx: point.x, dy: point.y)).tap()
            if app.buttons["录入宠物"].waitForExistence(timeout: 2)
                || app.buttons["添加新宠物"].waitForExistence(timeout: 2)
                || app.textFields["比如：咪咪"].waitForExistence(timeout: 1)
                || app.buttons["关闭伙伴面板"].waitForExistence(timeout: 1) {
                continue
            }
            rotatePlanet(in: app)
        }
        if !catSeen && allowSkip {
            throw XCTSkip("默认猫咪不在画面内；请手动打开宠物录入页后重跑本用例")
        }
        XCTFail("点击猫咪未能进入伙伴面板或宠物录入表单")
    }

    // Returns the normalized tap point of the largest orange-fur blob (the
    // default cat), or nil when no cat is on screen.
    private func defaultCatPoint() -> CGPoint? {
        let image = XCUIScreen.main.screenshot().image.cgImage!
        let width = image.width, height = image.height
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        bytes.withUnsafeMutableBytes { data in
            let context = CGContext(data: data.baseAddress, width: width, height: height,
                bitsPerComponent: 8, bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)!
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        }
        let step = 3
        let top = height / 8, bottom = height * 4 / 5
        let cols = width / step, rows = (bottom - top) / step
        var mask = [Bool](repeating: false, count: cols * rows)
        for row in 0..<rows {
            for col in 0..<cols {
                let i = ((top + row * step) * width + col * step) * 4
                let r = Int(bytes[i]), g = Int(bytes[i + 1]), b = Int(bytes[i + 2])
                mask[row * cols + col] = r > 65 && g > 30 && r * 10 > g * 13 && g * 10 > b * 13
            }
        }
        var best = 0, bestX = 0, bestY = 0, visited = [Bool](repeating: false, count: mask.count)
        for start in 0..<mask.count where mask[start] && !visited[start] {
            var queue = [start], head = 0, sumX = 0, sumY = 0, count = 0
            visited[start] = true
            while head < queue.count {
                let cell = queue[head]
                head += 1
                let x = cell % cols, y = cell / cols
                sumX += x
                sumY += y
                count += 1
                let neighbors = [x > 0 ? cell - 1 : cell, x + 1 < cols ? cell + 1 : cell,
                    y > 0 ? cell - cols : cell, y + 1 < rows ? cell + cols : cell]
                for neighbor in neighbors where neighbor != cell && mask[neighbor] && !visited[neighbor] {
                    visited[neighbor] = true
                    queue.append(neighbor)
                }
            }
            if count > best {
                best = count
                bestX = sumX
                bestY = sumY
            }
        }
        guard best >= 6 else { return nil }
        return CGPoint(x: Double((bestX / best) * step) / Double(width),
            y: Double(top + (bestY / best) * step) / Double(height))
    }

    private func snapshot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
