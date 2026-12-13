import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
#if DEBUG
        startPlanetReviewIfRequested()
#endif
    }

#if DEBUG
    private var planetReviewStarted = false

    /// 采用 UIScene 后 AppDelegate 不再持有窗口，星球截图改从当前场景的窗口取。
    private var activeWindow: UIWindow? {
        if let window = self.window { return window }
        return UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }
            .first { $0.isKeyWindow }
    }

    private enum PlanetReviewView: String, CaseIterable {
        case opening, close, river, bank, mouth, fish
    }

    private func startPlanetReviewIfRequested() {
        let arguments = ProcessInfo.processInfo.arguments
        guard !planetReviewStarted, arguments.contains("--capture-planet-review") else { return }
        planetReviewStarted = true
        func argument(_ flag: String) -> String? {
            guard let index = arguments.firstIndex(of: flag), index + 1 < arguments.count else { return nil }
            return arguments[index + 1]
        }
        let id = argument("--planet-review-id") ?? UUID().uuidString
        let look = argument("--planet-review-look") ?? "lit"
        guard id.range(of: "^[a-zA-Z0-9_-]{1,64}$", options: .regularExpression) != nil,
              ["original", "material", "lit", "legacy-turf", "rock-baseline", "rock-textured", "rock-back", "grass-hide", "grass-hide-next",
               "volcano", "volcano-before", "volcano-live", "tree-oak", "tree-birch", "tree-camphor", "tree-palm", "bridge-north", "bridge-south"].contains(look) else {
            NSLog("Planet review arguments are invalid")
            return
        }
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("planet-review-\(id)", isDirectory: true)
        guard !FileManager.default.fileExists(atPath: directory.path) else {
            NSLog("Planet review ID already exists: %@", id)
            return
        }
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
            capturePlanetReview(.opening, look: look, directory: directory, attempts: 60)
        } catch {
            NSLog("Planet review directory failed: %@", error.localizedDescription)
        }
    }

    private func capturePlanetReview(_ view: PlanetReviewView, look: String, directory: URL, attempts: Int) {
        guard attempts > 0 else {
            NSLog("Planet review timed out: %@", view.rawValue)
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { [weak self] in
            guard let self else { return }
            let retry = { self.capturePlanetReview(view, look: look, directory: directory, attempts: attempts - 1) }
            guard UIApplication.shared.applicationState == .active else { retry(); return }
            guard let window = activeWindow,
                  let webView = (window.rootViewController as? CAPBridgeViewController)?.webView else {
                retry()
                return
            }
            let probe = """
                (() => {
                    const url = new URL(location.href);
                    if (url.searchParams.get('planetReview') !== '\(view.rawValue)' ||
                        url.searchParams.get('planetLook') !== '\(look)') {
                        url.searchParams.delete('planetSample');
                        url.searchParams.set('planetReview', '\(view.rawValue)');
                        url.searchParams.set('planetLook', '\(look)');
                        location.replace(url.href);
                        return null;
                    }
                    const home = document.querySelector('.planet-lab--home[data-state="ready"]');
                    const canvas = home?.querySelector('[data-testid="planet-preview-canvas"]');
                    const metrics = home?.querySelector('[data-testid="planet-preview-metrics"]');
                    if (!canvas || !metrics) return null;
                    const frame = JSON.parse(metrics.textContent);
                    if (url.searchParams.get('planetLook') === 'volcano-live' && url.searchParams.get('planetReview') === 'close' && !frame.reducedMotion && frame.simulationTime < 5) return null;
                    const rect = canvas.getBoundingClientRect();
                    if (frame.state !== 'ready' || frame.triangles < 1000 || !rect.width ||
                        !rect.height || !canvas.width || !canvas.height) return null;
                    const entry = [...document.querySelectorAll('script[type="module"][src]')].map(script => new URL(script.src).pathname);
                    return JSON.stringify({
                        scene: frame.version, reducedMotion: frame.reducedMotion, simulationTime: frame.simulationTime, position: frame.waterStationScreen, rootRotation: frame.rootQuaternion,
                        triangles: frame.triangles, drawCalls: frame.calls, fps: frame.fps, frameP95Ms: frame.frameP95Ms, grass: frame.homeGround, entry,
                        canvas: { width: canvas.width, height: canvas.height, cssWidth: rect.width, cssHeight: rect.height,
                            pixelRatio: canvas.width / rect.width, devicePixelRatio }
                    });
                })()
                """
            webView.evaluateJavaScript(probe) { raw, _ in
                guard let raw = raw as? String,
                      let parsed = try? JSONSerialization.jsonObject(with: Data(raw.utf8)),
                      var metadata = parsed as? [String: Any] else { retry(); return }
                var drewWindow = false
                let image = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in
                    drewWindow = window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
                }
                guard drewWindow, let pixels = image.cgImage,
                      let sampleColors = self.planetReviewColorCount(pixels), sampleColors >= 24,
                      let png = image.pngData() else { retry(); return }
                do {
                    let settings = Bundle.main.infoDictionary
                    metadata["capture"] = view.rawValue
                    metadata["look"] = look
                    metadata["device"] = self.planetReviewDeviceModel()
                    metadata["iOS"] = UIDevice.current.systemVersion
                    metadata["version"] = settings?["CFBundleShortVersionString"]
                    metadata["build"] = settings?["CFBundleVersion"]
                    metadata["timestamp"] = ISO8601DateFormatter().string(from: Date())
                    metadata["image"] = ["width": pixels.width, "height": pixels.height, "sampleColors": sampleColors]
                    try png.write(to: directory.appendingPathComponent("\(view.rawValue).png"), options: .atomic)
                    try self.writePlanetReviewJSON(metadata, to: directory.appendingPathComponent("\(view.rawValue).json"))
                    switch view {
                    case .opening: self.capturePlanetReview(.close, look: look, directory: directory, attempts: 60)
                    case .close: self.capturePlanetReview(.river, look: look, directory: directory, attempts: 60)
                    case .river: self.capturePlanetReview(.bank, look: look, directory: directory, attempts: 60)
                    case .bank: self.capturePlanetReview(.mouth, look: look, directory: directory, attempts: 60)
                    case .mouth: self.capturePlanetReview(.fish, look: look, directory: directory, attempts: 60)
                    case .fish:
                        let result = ["directory": directory.lastPathComponent, "captures": PlanetReviewView.allCases.map(\.rawValue)] as [String: Any]
                        try self.writePlanetReviewJSON(result, to: directory.appendingPathComponent("complete.json"))
                        NSLog("Planet review capture complete: %@", directory.lastPathComponent)
                        webView.evaluateJavaScript("""
                            (() => {
                                const url = new URL(location.href);
                                url.searchParams.delete('planetReview');
                                url.searchParams.delete('planetLook');
                                location.replace(url.href);
                            })()
                            """, completionHandler: nil)
                    }
                } catch {
                    NSLog("Planet review could not save %@: %@", view.rawValue, error.localizedDescription)
                }
            }
        }
    }

    private func writePlanetReviewJSON(_ values: [String: Any], to file: URL) throws {
        let data = try JSONSerialization.data(withJSONObject: values, options: [.prettyPrinted, .sortedKeys])
        try data.write(to: file, options: .atomic)
    }

    private func planetReviewColorCount(_ image: CGImage) -> Int? {
        let width = 12, height = 20
        let crop = CGRect(x: image.width / 6, y: image.height / 4, width: image.width * 2 / 3, height: image.height / 2)
        guard let center = image.cropping(to: crop),
              let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                      bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue),
              let bytes = context.data?.assumingMemoryBound(to: UInt8.self) else { return nil }
        context.draw(center, in: CGRect(x: 0, y: 0, width: width, height: height))
        var colors = Set<Int>()
        for index in 0..<(width * height) {
            let offset = index * 4
            let red = Int(bytes[offset] / 8)
            let green = Int(bytes[offset + 1] / 8)
            let blue = Int(bytes[offset + 2] / 8)
            colors.insert(red << 10 | green << 5 | blue)
        }
        return colors.count
    }

    private func planetReviewDeviceModel() -> String {
        var system = utsname()
        uname(&system)
        return withUnsafeBytes(of: &system.machine) {
            String(decoding: $0.prefix(while: { $0 != 0 }), as: UTF8.self)
        }
    }
#endif

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}

// MARK: - Scene lifecycle

/// UIKit requires UIScene adoption. The window lives on the scene; the storyboard still
/// supplies CAPBridgeViewController, so nothing about the Capacitor bridge changes.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        // UIKit already creates the window when UIMainStoryboardFile is set; only build one when it did not.
        if window == nil {
            let sceneWindow = UIWindow(windowScene: windowScene)
            sceneWindow.rootViewController = UIStoryboard(name: "Main", bundle: nil).instantiateInitialViewController()
            window = sceneWindow
        }
        window?.makeKeyAndVisible()

        // URLs and Universal Links that cold-started the scene still have to reach the Capacitor plugins.
        for context in connectionOptions.urlContexts {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: context.url, options: [:])
        }
        for activity in connectionOptions.userActivities {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: activity, restorationHandler: { _ in })
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        for context in URLContexts {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: context.url, options: [:])
        }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
    }
}
