import SwiftUI
import UIKit
import UIKit.UIGestureRecognizerSubclass
import WebKit
import os

enum PlanetWebLoadState: Equatable {
    case loading
    case ready
    case failed(String)

    var accessibilityValue: String {
        switch self {
        case .loading: "loading"
        case .ready: "ready"
        case .failed: "error"
        }
    }
}

enum PlanetThermalPolicy {
    static func tier(
        for thermalState: ProcessInfo.ThermalState,
        lowPowerMode: Bool
    ) -> Int {
        switch thermalState {
        case .serious, .critical:
            return 2
        case .fair:
            return 1
        case .nominal:
            return lowPowerMode ? 1 : 0
        @unknown default:
            return lowPowerMode ? 1 : 0
        }
    }
}

enum PlanetWebTarget: Equatable, Sendable {
    case pet(String)
    case device(String)
    case newPet

    init?(messageBody: Any) {
        guard let body = messageBody as? [String: Any],
              let kind = body["kind"] as? String,
              let id = body["id"] as? String
        else {
            return nil
        }
        switch kind {
        case "pet" where !id.isEmpty: self = .pet(id)
        case "device" where !id.isEmpty: self = .device(id)
        case "newPet" where id.isEmpty: self = .newPet
        default: return nil
        }
    }
}

/// Route B's Web 3D island. The transparent native home chrome sits above this
/// WKWebView; tapping 探针/母舰/扫码 still opens the SwiftUI pages.
struct PlanetSceneView: View {
    let seed: PlanetWebSeed
    let isActive: Bool
    var locateRequest: PlanetLocateRequest? = nil
    let onOpen: (PlanetWebTarget) -> Void

    @State private var webURL: URL?
    @State private var loadState: PlanetWebLoadState = .loading
    @State private var reloadToken = 0
    @State private var catPickValue: String?

    var body: some View {
        ZStack {
            island
            #if DEBUG
            catPickProbe
            #endif
        }
        .background(SilifieldPalette.deepGreen)
        .task { await prepareServer() }
    }

    private var island: some View {
        ZStack {
            if let webURL {
                PlanetWebRepresentable(
                    url: webURL,
                    seed: seed,
                    reloadToken: reloadToken,
                    state: $loadState,
                    catPick: $catPickValue,
                    isActive: isActive,
                    locateRequest: locateRequest,
                    onOpen: onOpen
                )
                .ignoresSafeArea()
            }

            switch loadState {
            case .loading:
                loadingView
            case let .failed(message):
                failureView(message)
            case .ready:
                EmptyView()
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("猫咪星球")
        .accessibilityHint("拖动旋转，双指缩放，双击复位")
        .accessibilityIdentifier("planet.scene")
        .accessibilityValue(loadState.accessibilityValue)
    }

    #if DEBUG
    /// Test-only probe: the live normalized screen position of a point whose
    /// pick ray lands on the itinerary cat, so UI tests can tap a moving target
    /// instead of a fixed coordinate. The value is "none" while no such point
    /// exists, so reading it never fails on a missing element.
    @ViewBuilder
    private var catPickProbe: some View {
        if catPickProbeEnabled {
            Color.clear
                .frame(width: 2, height: 2)
                .accessibilityElement()
                .accessibilityIdentifier("planet.catPick")
                .accessibilityValue(catPickValue ?? "none")
                .allowsHitTesting(false)
        }
    }

    private var catPickProbeEnabled: Bool {
        ProcessInfo.processInfo.arguments.contains("-planet-cat-pick")
    }
    #endif

    private var loadingView: some View {
        VStack(spacing: 12) {
            ProgressView()
                .scaleEffect(1.15)
                .tint(.white)
            Text("正在载入 Web 3D 星球…")
                .font(SilifieldTypography.body(13, weight: .medium))
                .foregroundStyle(.white.opacity(0.88))
            Text("首次打开需要加载星球模型和材质")
                .font(SilifieldTypography.caption(11))
                .foregroundStyle(.white.opacity(0.58))
        }
        .padding(.horizontal, 26)
        .padding(.vertical, 20)
        .background(.black.opacity(0.42), in: RoundedRectangle(cornerRadius: 20))
    }

    private func failureView(_ message: String) -> some View {
        VStack(spacing: 12) {
            Image(systemName: "exclamationmark.triangle.fill")
                .font(.system(size: 24, weight: .semibold))
                .foregroundStyle(SilifieldPalette.goldLight)
            Text("Web 3D 星球没有加载成功")
                .font(SilifieldTypography.body(15, weight: .semibold))
                .foregroundStyle(.white)
            Text(message)
                .font(SilifieldTypography.caption(11))
                .foregroundStyle(.white.opacity(0.68))
                .multilineTextAlignment(.center)
                .lineLimit(4)
                .fixedSize(horizontal: false, vertical: true)
            Button("重新载入") {
                loadState = .loading
                if webURL == nil {
                    Task { await prepareServer() }
                } else {
                    reloadToken += 1
                }
            }
            .buttonStyle(SoftGlassButtonStyle())
        }
        .padding(22)
        .background(.black.opacity(0.58), in: RoundedRectangle(cornerRadius: 20))
        .padding(.horizontal, 28)
    }

    private func prepareServer() async {
        guard webURL == nil else { return }
        do {
            webURL = try await PlanetWebServer.shared.start()
        } catch {
            loadState = .failed(error.localizedDescription)
        }
    }
}

private struct PlanetWebRepresentable: UIViewRepresentable {
    let url: URL
    let seed: PlanetWebSeed
    let reloadToken: Int
    @Binding var state: PlanetWebLoadState
    @Binding var catPick: String?
    let isActive: Bool
    let locateRequest: PlanetLocateRequest?
    let onOpen: (PlanetWebTarget) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.userContentController.addUserScript(
            WKUserScript(
                source: seed.scriptSource,
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
        )
        configuration.userContentController.addUserScript(Self.islandScript)
        configuration.userContentController.add(context.coordinator, name: "planetBridge")

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        // The native home uses a dark overlay for its white chrome, while the
        // Web 3D scene is authored for the light color scheme. Without this
        // WKWebView would receive prefers-color-scheme: dark and auto-darken.
        webView.overrideUserInterfaceStyle = .light
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsLinkPreview = false
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0.05, green: 0.10, blue: 0.07, alpha: 1)
        #if DEBUG
        if #available(iOS 16.4, *) {
            webView.isInspectable = true
        }
        #endif
        context.coordinator.onOpen = onOpen
        context.coordinator.catPick = $catPick
        context.coordinator.load(
            webView: webView,
            url: url,
            seed: seed,
            state: $state,
            token: reloadToken,
            active: isActive
        )
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        context.coordinator.state = $state
        context.coordinator.catPick = $catPick
        context.coordinator.onOpen = onOpen
        context.coordinator.updateSeed(seed, isActive: isActive)
        context.coordinator.setActive(isActive)
        context.coordinator.sendLocateIfNeeded(locateRequest)
        if context.coordinator.loadedToken != reloadToken {
            context.coordinator.reload()
        }
    }

    private static let islandScript: WKUserScript = {
        let source = """
        (() => {
          const style = document.createElement('style');
          style.textContent = `
            .planet-lab--home > *:not(.planet-lab__canvas):not(.planet-lab__loading) {
              display: none !important;
            }
            html, body {
              background: #0d1811;
              overscroll-behavior: none;
              -webkit-user-select: none;
              -webkit-touch-callout: none;
            }
          `;
          document.documentElement.appendChild(style);
        })();
        """
        return WKUserScript(
            source: source,
            injectionTime: .atDocumentEnd,
            forMainFrameOnly: true
        )
    }()

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
        var state: Binding<PlanetWebLoadState>?
        var onOpen: ((PlanetWebTarget) -> Void)?
        private(set) var loadedToken: Int?
        private weak var webView: WKWebView?
        private var targetURL: URL?
        private var probeTask: Task<Void, Never>?
        private var catPickTask: Task<Void, Never>?
        var catPick: Binding<String?>?
        private var active = true
        private var pageIsReady = false
        private var appliedSeedSignature: String?
        private var pendingSeed: PlanetWebSeed?
        private var needsReloadOnActive = false
        private var autoRetryCount = 0
        private var lastSentThermalTier: Int?
        private var lastLocateNonce: UUID?
        private var pendingLocate: PlanetLocateRequest?
        nonisolated(unsafe) private var thermalObservers: [NSObjectProtocol] = []
        private var metricsTask: Task<Void, Never>?
        private var simulatedFailureUsed = false
        private let metricsLogger = Logger(
            subsystem: "com.pawlink.silifield.dev",
            category: "PlanetWeb"
        )
        private let metricsEnabled: Bool = {
            #if DEBUG
            ProcessInfo.processInfo.arguments.contains("-planet-metrics")
            #else
            false
            #endif
        }()
        private let catPickEnabled: Bool = {
            #if DEBUG
            ProcessInfo.processInfo.arguments.contains("-planet-cat-pick")
            #else
            false
            #endif
        }()

        deinit {
            let center = NotificationCenter.default
            for observer in thermalObservers {
                center.removeObserver(observer)
            }
        }

        func userContentController(
            _ userContentController: WKUserContentController,
            didReceive message: WKScriptMessage
        ) {
            guard message.name == "planetBridge",
                  let target = PlanetWebTarget(messageBody: message.body)
            else {
                return
            }
            onOpen?(target)
        }

        func load(
            webView: WKWebView,
            url: URL,
            seed: PlanetWebSeed,
            state: Binding<PlanetWebLoadState>,
            token: Int,
            active: Bool
        ) {
            self.webView = webView
            self.state = state
            targetURL = url
            loadedToken = token
            self.active = active
            appliedSeedSignature = seed.reloadSignature
            pendingSeed = nil
            needsReloadOnActive = false
            autoRetryCount = 0
            startLoading(url)
        }

        func updateSeed(_ seed: PlanetWebSeed, isActive: Bool) {
            let sig = seed.reloadSignature
            guard sig != appliedSeedSignature else { return }
            pendingSeed = seed
            if isActive {
                applyPendingSeedIfNeeded()
            }
        }

        private func applyPendingSeedIfNeeded() {
            guard let seed = pendingSeed, let webView, let url = targetURL else { return }
            pendingSeed = nil
            appliedSeedSignature = seed.reloadSignature
            let controller = webView.configuration.userContentController
            controller.removeAllUserScripts()
            controller.addUserScript(
                WKUserScript(
                    source: seed.scriptSource,
                    injectionTime: .atDocumentStart,
                    forMainFrameOnly: true
                )
            )
            controller.addUserScript(PlanetWebRepresentable.islandScript)
            needsReloadOnActive = false
            autoRetryCount = 0
            startLoading(url)
        }

        func reload() {
            guard let url = targetURL else { return }
            loadedToken = (loadedToken ?? -1) + 1
            needsReloadOnActive = false
            autoRetryCount = 0
            startLoading(url)
        }

        func setActive(_ active: Bool) {
            guard self.active != active else { return }
            self.active = active
            if active {
                if pendingSeed != nil {
                    applyPendingSeedIfNeeded()
                    return
                }
                if needsReloadOnActive, let url = targetURL {
                    needsReloadOnActive = false
                    autoRetryCount = 0
                    startLoading(url)
                    return
                }
            }
            if pageIsReady {
                sendActiveState()
            }
        }

        func sendLocateIfNeeded(_ request: PlanetLocateRequest?) {
            guard let request, request.nonce != lastLocateNonce else { return }
            pendingLocate = request
            guard pageIsReady, let webView else { return }
            lastLocateNonce = request.nonce
            pendingLocate = nil
            let escapedKind = request.kind.replacingOccurrences(of: "'", with: "")
            let escapedID = request.id
                .replacingOccurrences(of: "\\", with: "\\\\")
                .replacingOccurrences(of: "'", with: "\\'")
            let script = """
            window.dispatchEvent(new CustomEvent('silifield-native-locate', {
              detail: { kind: '\(escapedKind)', id: '\(escapedID)' }
            }));
            """
            Task { @MainActor in
                _ = try? await webView.evaluateJavaScript(script)
            }
        }

        private func sendActiveState() {
            guard let webView else { return }
            let value = active ? "true" : "false"
            let script = """
            window.dispatchEvent(new CustomEvent('silifield-native-activity', {
              detail: { active: \(value) }
            }));
            """
            Task { @MainActor in
                _ = try? await webView.evaluateJavaScript(script)
            }
        }

        private func startObservingThermalIfNeeded() {
            guard thermalObservers.isEmpty else { return }
            let center = NotificationCenter.default
            let handler: @Sendable (Notification) -> Void = { [weak self] _ in
                Task { @MainActor [weak self] in
                    self?.sendThermalState(force: false)
                }
            }
            thermalObservers = [
                center.addObserver(
                    forName: ProcessInfo.thermalStateDidChangeNotification,
                    object: nil,
                    queue: .main,
                    using: handler
                ),
                center.addObserver(
                    forName: .NSProcessInfoPowerStateDidChange,
                    object: nil,
                    queue: .main,
                    using: handler
                ),
            ]
        }

        private func sendThermalState(force: Bool) {
            guard pageIsReady, let webView else { return }
            let processInfo = ProcessInfo.processInfo
            let state = processInfo.thermalState
            let lowPower = processInfo.isLowPowerModeEnabled
            let tier = PlanetThermalPolicy.tier(for: state, lowPowerMode: lowPower)
            guard force || lastSentThermalTier != tier else { return }
            lastSentThermalTier = tier
            let lowPowerLiteral = lowPower ? "true" : "false"
            let script = """
            window.dispatchEvent(new CustomEvent('silifield-native-thermal', {
              detail: { tier: \(tier), thermalState: \(state.rawValue), lowPower: \(lowPowerLiteral) }
            }));
            """
            Task { @MainActor in
                _ = try? await webView.evaluateJavaScript(script)
            }
        }

        private func startLoading(_ url: URL) {
            probeTask?.cancel()
            probeTask = nil
            metricsTask?.cancel()
            metricsTask = nil
            catPickTask?.cancel()
            catPickTask = nil
            catPick?.wrappedValue = nil
            pageIsReady = false
            #if DEBUG
            if ProcessInfo.processInfo.arguments.contains("-planet-web-fail-once"),
               !simulatedFailureUsed {
                simulatedFailureUsed = true
                Task { @MainActor [weak self] in
                    try? await Task.sleep(for: .milliseconds(100))
                    guard let self, !self.pageIsReady else { return }
                    self.state?.wrappedValue = .failed(
                        "已模拟 Web 3D 加载失败，点“重新载入”继续。"
                    )
                }
                return
            }
            #endif
            state?.wrappedValue = .loading
            var request = URLRequest(url: url)
            request.cachePolicy = .reloadIgnoringLocalCacheData
            webView?.load(request)
        }

        func webView(
            _ webView: WKWebView,
            didFinish navigation: WKNavigation!
        ) {
            startProbing()
        }

        func webView(
            _ webView: WKWebView,
            didFail navigation: WKNavigation!,
            withError error: Error
        ) {
            failNavigation(error)
        }

        func webView(
            _ webView: WKWebView,
            didFailProvisionalNavigation navigation: WKNavigation!,
            withError error: Error
        ) {
            failNavigation(error)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            pageIsReady = false
            if !active {
                needsReloadOnActive = true
                return
            }
            state?.wrappedValue = .loading
            if let url = targetURL {
                startLoading(url)
            } else {
                webView.reload()
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
        ) {
            if let url = navigationAction.request.url,
               url.scheme == "http",
               url.host == "127.0.0.1" {
                decisionHandler(.allow)
            } else if navigationAction.request.url?.scheme == "about" {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
            }
        }

        private func failNavigation(_ error: Error) {
            let nsError = error as NSError
            if nsError.domain == NSURLErrorDomain,
               nsError.code == NSURLErrorCancelled {
                return
            }
            handleLoadFailure(error.localizedDescription)
        }

        private func handleLoadFailure(_ message: String) {
            pageIsReady = false
            if !active {
                // Never surface an error overlay while covered by Mothership/Probe/WaterControl;
                // silently recover when the user returns to Home.
                needsReloadOnActive = true
                return
            }
            if autoRetryCount < 1, let url = targetURL {
                autoRetryCount += 1
                state?.wrappedValue = .loading
                Task { @MainActor [weak self] in
                    try? await Task.sleep(for: .milliseconds(350))
                    guard let self, self.active, !self.pageIsReady else { return }
                    self.startLoading(url)
                }
                return
            }
            state?.wrappedValue = .failed(message)
        }

        private func startProbing() {
            probeTask?.cancel()
            probeTask = Task { @MainActor [weak self] in
                let deadline = Date().addingTimeInterval(90)
                while !Task.isCancelled, let self {
                    try? await Task.sleep(for: .milliseconds(300))
                    guard let webView = self.webView else { return }
                    let result = try? await webView.evaluateJavaScript(
                        "document.querySelector('[data-testid=\"planet-preview\"]')?.dataset.state ?? 'missing'"
                    )
                    let value = result as? String ?? "missing"
                    switch value {
                    case "ready":
                        self.pageIsReady = true
                        self.needsReloadOnActive = false
                        self.autoRetryCount = 0
                        self.lastSentThermalTier = nil
                        self.state?.wrappedValue = .ready
                        self.sendActiveState()
                        self.startObservingThermalIfNeeded()
                        self.sendThermalState(force: true)
                        self.sendLocateIfNeeded(self.pendingLocate)
                        self.startMetricsLoggingIfNeeded()
                        self.startCatPickIfNeeded()
                        self.probeTask = nil
                        return
                    case "error":
                        self.probeTask = nil
                        self.handleLoadFailure("Web 3D 控制器报告加载错误，请重新载入。")
                        return
                    default:
                        if !self.active {
                            // Pause timeout while Home is covered by another screen.
                            continue
                        }
                        if Date() > deadline {
                            self.probeTask = nil
                            self.handleLoadFailure("等待 Web 3D 星球初始化超时。")
                            return
                        }
                    }
                }
            }
        }

        /// DEBUG-only: publish the itinerary cat's projected position as
        /// normalized webview coordinates for the pick UI test.
        private func startCatPickIfNeeded() {
            guard catPickEnabled, catPickTask == nil else { return }
            catPickTask = Task { @MainActor [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .milliseconds(400))
                    guard !Task.isCancelled, let self, let webView = self.webView else {
                        return
                    }
                    let script = """
                    (() => {
                      const root = document.documentElement;
                      window.dispatchEvent(new CustomEvent('silifield-native-catpick'));
                      if (root.hasAttribute('data-silifield-cat-pick')) {
                        return root.getAttribute('data-silifield-cat-pick') || '';
                      }
                      const node = document.querySelector('output[data-testid="planet-preview-metrics"]');
                      if (!node) return '';
                      let data;
                      try { data = JSON.parse(node.textContent || '{}'); } catch (_) { return ''; }
                      const point = data.waterStationCatScreen || data.routineCatScreen;
                      if (!Array.isArray(point) || point.length < 2) return '';
                      return point[0] + ',' + point[1];
                    })()
                    """
                    let result = try? await webView.evaluateJavaScript(script)
                    let size = webView.bounds.size
                    guard size.width > 0, size.height > 0 else { continue }
                    let parts = (result as? String ?? "").split(separator: ",")
                    guard parts.count == 2,
                          let x = Double(parts[0]),
                          let y = Double(parts[1])
                    else {
                        self.catPick?.wrappedValue = nil
                        continue
                    }
                    self.catPick?.wrappedValue = String(
                        format: "%.4f,%.4f",
                        x / size.width,
                        y / size.height
                    )
                }
            }
        }

        /// DEBUG-only: keep the same samples in Documents so a paired device
        /// can hand them over through `devicectl device copy from`.
        private func appendMetricsFile(_ metrics: [String: Any]) {
            guard let documents = FileManager.default.urls(
                for: .documentDirectory,
                in: .userDomainMask
            ).first else {
                return
            }
            var payload = metrics
            payload["active"] = active
            payload["thermalState"] = ProcessInfo.processInfo.thermalState.rawValue
            payload["appFootprintBytes"] = Self.physicalFootprint()
            payload["timestamp"] = ISO8601DateFormatter().string(from: Date())
            guard let data = try? JSONSerialization.data(withJSONObject: payload) else {
                return
            }
            var line = data
            line.append(0x0A)
            let url = documents.appendingPathComponent("planet-metrics.jsonl")
            if let handle = try? FileHandle(forWritingTo: url) {
                handle.seekToEndOfFile()
                handle.write(line)
                try? handle.close()
            } else {
                try? line.write(to: url, options: .atomic)
            }
        }

        private static func physicalFootprint() -> Int {
            var info = task_vm_info_data_t()
            var count = mach_msg_type_number_t(
                MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size
            )
            let result = withUnsafeMutablePointer(to: &info) { pointer in
                pointer.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                    task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
                }
            }
            return result == KERN_SUCCESS ? Int(info.phys_footprint) : -1
        }

        private func startMetricsLoggingIfNeeded() {
            guard metricsEnabled, metricsTask == nil else { return }
            metricsTask = Task { @MainActor [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(2))
                    guard !Task.isCancelled, let self, let webView = self.webView else {
                        return
                    }
                    let script = """
                    document.querySelector(
                      'output[data-testid="planet-preview-metrics"]'
                    )?.textContent ?? ''
                    """
                    let result = try? await webView.evaluateJavaScript(script)
                    guard let text = result as? String,
                          let data = text.data(using: .utf8),
                          let metrics = try? JSONSerialization.jsonObject(with: data)
                            as? [String: Any]
                    else {
                        continue
                    }
                    let fps = (metrics["fps"] as? NSNumber)?.intValue ?? -1
                    let p95 = (metrics["frameP95Ms"] as? NSNumber)?.doubleValue ?? -1
                    let calls = (metrics["calls"] as? NSNumber)?.intValue ?? -1
                    let triangles = (metrics["triangles"] as? NSNumber)?.intValue ?? -1
                    let geometries = (metrics["geometries"] as? NSNumber)?.intValue ?? -1
                    let textures = (metrics["textures"] as? NSNumber)?.intValue ?? -1
                    let loaded = (metrics["loadedBytes"] as? NSNumber)?.intValue ?? -1
                    let residents = (metrics["residentCount"] as? NSNumber)?.intValue ?? -1
                    let tier = (metrics["thermalTier"] as? NSNumber)?.intValue ?? -1
                    let dpr = (metrics["pixelRatio"] as? NSNumber)?.doubleValue ?? -1
                    self.metricsLogger.info(
                        "Web 3D metrics fps=\(fps) p95=\(p95) calls=\(calls) triangles=\(triangles) geometries=\(geometries) textures=\(textures) loadedBytes=\(loaded) residents=\(residents) tier=\(tier) dpr=\(dpr) active=\(self.active)"
                    )
                    self.appendMetricsFile(metrics)
                }
            }
        }
    }
}

struct StudioSavePayload: Sendable {
    let catID: String?
    let name: String
    let gender: String
    let breed: String
    let coatJSON: String
    let avatarPNGData: Data?
}

/// Interactive 3D rotating water station preview used inside ProbeView, hosted in
/// PlanetSceneView.swift to keep the single-file WebKit boundary intact.
struct NativeWaterStationPreview: View {
    @State private var previewURL: URL?

    var body: some View {
        Group {
            if let previewURL {
                NativeWaterPreviewRepresentable(url: previewURL)
            } else {
                Color.clear
            }
        }
        .accessibilityIdentifier("probe.waterPreview")
        .task {
            if let indexURL = try? await PlanetWebServer.shared.start() {
                previewURL = indexURL
                    .deletingLastPathComponent()
                    .appendingPathComponent("water-preview.html")
            }
        }
    }
}

private struct NativeWaterPreviewRepresentable: UIViewRepresentable {
    let url: URL

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        let webView = InteractivePreviewWebView(frame: .zero, configuration: configuration)
        webView.overrideUserInterfaceStyle = .light
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.panGestureRecognizer.isEnabled = false
        webView.scrollView.pinchGestureRecognizer?.isEnabled = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsLinkPreview = false
        webView.isOpaque = false
        webView.backgroundColor = .clear
        var request = URLRequest(url: url)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        webView.load(request)
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}
}

/// WKWebView subclass that prevents any enclosing ScrollView or iOS
/// navigation interactive-pop gesture from firing while the user touches or
/// drags inside a 3D model viewport, leaving gestures outside untouched.
private final class InteractivePreviewWebView: WKWebView, UIGestureRecognizerDelegate {
    private let wiredGestures = NSHashTable<UIGestureRecognizer>.weakObjects()
    private let wiredScrollViews = NSHashTable<UIScrollView>.weakObjects()

    private lazy var scrollLockRecognizer: ModelOrbitScrollBlocker = {
        let recognizer = ModelOrbitScrollBlocker(webView: self)
        recognizer.cancelsTouchesInView = false
        recognizer.delaysTouchesBegan = false
        recognizer.delaysTouchesEnded = false
        recognizer.delegate = self
        return recognizer
    }()

    override init(frame: CGRect, configuration: WKWebViewConfiguration) {
        super.init(frame: frame, configuration: configuration)
        addGestureRecognizer(scrollLockRecognizer)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func didMoveToSuperview() {
        super.didMoveToSuperview()
        wireAncestorGestures()
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        wireAncestorGestures()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        wireAncestorGestures()
    }

    private func wireAncestorGestures() {
        guard window != nil else { return }
        var current = superview
        while let view = current {
            if let scrollView = view as? UIScrollView,
               scrollView !== self.scrollView,
               !wiredScrollViews.contains(scrollView) {
                wiredScrollViews.add(scrollView)
                scrollView.delaysContentTouches = false
            }
            for gesture in view.gestureRecognizers ?? [] where isAncestorInterferingGesture(gesture) {
                if !wiredGestures.contains(gesture) {
                    wiredGestures.add(gesture)
                    gesture.require(toFail: scrollLockRecognizer)
                }
            }
            current = view.superview
        }
        var responder: UIResponder? = next
        while let currentResponder = responder {
            if let nav = currentResponder as? UINavigationController {
                if let edgePop = nav.interactivePopGestureRecognizer,
                   !wiredGestures.contains(edgePop) {
                    wiredGestures.add(edgePop)
                    edgePop.require(toFail: scrollLockRecognizer)
                }
                if #available(iOS 26.0, *),
                   let contentPop = nav.interactiveContentPopGestureRecognizer,
                   !wiredGestures.contains(contentPop) {
                    wiredGestures.add(contentPop)
                    contentPop.require(toFail: scrollLockRecognizer)
                }
            }
            responder = currentResponder.next
        }
    }

    func isAncestorInterferingGesture(_ other: UIGestureRecognizer) -> Bool {
        guard other !== scrollLockRecognizer else { return false }
        guard let otherView = other.view,
              otherView !== self,
              self.isDescendant(of: otherView)
        else {
            return false
        }
        if otherView is UIScrollView || other is UIPanGestureRecognizer {
            return true
        }
        let typeName = String(describing: type(of: other))
        return typeName.localizedCaseInsensitiveContains("Scroll")
            || typeName.localizedCaseInsensitiveContains("Pan")
            || typeName.localizedCaseInsensitiveContains("Pop")
            || typeName.localizedCaseInsensitiveContains("Swipe")
            || typeName.localizedCaseInsensitiveContains("Navigation")
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldBeRequiredToFailBy otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        isAncestorInterferingGesture(otherGestureRecognizer)
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
    ) -> Bool {
        !isAncestorInterferingGesture(otherGestureRecognizer)
    }
}

private final class ModelOrbitScrollBlocker: UIGestureRecognizer {
    private weak var previewWebView: InteractivePreviewWebView?
    private var activeTouches = Set<UITouch>()

    init(webView: InteractivePreviewWebView) {
        self.previewWebView = webView
        super.init(target: nil, action: nil)
    }

    override func canPrevent(_ preventedGestureRecognizer: UIGestureRecognizer) -> Bool {
        previewWebView?.isAncestorInterferingGesture(preventedGestureRecognizer) ?? false
    }

    override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool {
        false
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        super.touchesBegan(touches, with: event)
        activeTouches.formUnion(touches)
        if state == .possible {
            state = .began
        }
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
        super.touchesMoved(touches, with: event)
        if state == .began || state == .changed {
            state = .changed
        }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
        super.touchesEnded(touches, with: event)
        activeTouches.subtract(touches)
        if activeTouches.isEmpty {
            state = .ended
        }
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
        super.touchesCancelled(touches, with: event)
        activeTouches.subtract(touches)
        if activeTouches.isEmpty {
            state = .cancelled
        }
    }

    override func reset() {
        super.reset()
        activeTouches.removeAll()
    }
}

/// Full-screen 13-breed 3D Cat Studio hosted in the same WKWebView boundary file
/// and local WebPlanet server so all sculpt/paint/groom features match the original app 1:1.
struct NativeCatStudioSheet: View {
    let seed: PlanetWebSeed
    let catID: String?
    let onSave: (StudioSavePayload) -> Void
    let onClose: () -> Void

    @State private var studioURL: URL?
    @State private var loadError: String?

    var body: some View {
        ZStack {
            Color(hex: 0xF7F4ED).ignoresSafeArea()
            if let studioURL {
                NativeStudioWebRepresentable(
                    url: studioURL,
                    seed: seed,
                    onSave: onSave,
                    onClose: onClose
                )
                .ignoresSafeArea()
            } else if let loadError {
                VStack(spacing: 14) {
                    Text("3D 猫咪工坊加载失败")
                        .font(SilifieldTypography.title(18))
                        .foregroundStyle(SilifieldPalette.ink)
                    Text(loadError)
                        .font(SilifieldTypography.body(13))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                    Button("返回") { onClose() }
                        .buttonStyle(SecondaryButtonStyle())
                }
                .padding(24)
            } else {
                ProgressView("正在打开 3D 猫咪工坊…")
                    .tint(SilifieldPalette.ink)
            }
        }
        .task {
            do {
                let indexURL = try await PlanetWebServer.shared.start()
                var components = URLComponents(
                    url: indexURL.deletingLastPathComponent().appendingPathComponent("studio.html"),
                    resolvingAgainstBaseURL: false
                )
                if let catID, !catID.isEmpty {
                    components?.queryItems = [URLQueryItem(name: "catId", value: catID)]
                }
                studioURL = components?.url
            } catch {
                loadError = error.localizedDescription
            }
        }
    }
}

private struct NativeStudioWebRepresentable: UIViewRepresentable {
    let url: URL
    let seed: PlanetWebSeed
    let onSave: (StudioSavePayload) -> Void
    let onClose: () -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onSave: onSave, onClose: onClose)
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.userContentController.addUserScript(
            WKUserScript(
                source: seed.scriptSource,
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
        )
        configuration.userContentController.add(context.coordinator, name: "studioBridge")

        let webView = InteractivePreviewWebView(frame: .zero, configuration: configuration)
        webView.overrideUserInterfaceStyle = .light
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        webView.scrollView.panGestureRecognizer.isEnabled = false
        webView.scrollView.pinchGestureRecognizer?.isEnabled = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsLinkPreview = false
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0.95, green: 0.93, blue: 0.87, alpha: 1)
        var request = URLRequest(url: url)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        webView.load(request)
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        context.coordinator.onSave = onSave
        context.coordinator.onClose = onClose
    }

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandler {
        var onSave: (StudioSavePayload) -> Void
        var onClose: () -> Void

        init(
            onSave: @escaping (StudioSavePayload) -> Void,
            onClose: @escaping () -> Void
        ) {
            self.onSave = onSave
            self.onClose = onClose
        }

        func userContentController(
            _ userContentController: WKUserContentController,
            didReceive message: WKScriptMessage
        ) {
            guard message.name == "studioBridge",
                  let body = message.body as? [String: Any],
                  let kind = body["kind"] as? String
            else {
                return
            }
            if kind == "save" {
                let avatarBase64 = body["avatarBase64"] as? String ?? ""
                let avatarData = avatarBase64.isEmpty ? nil : Data(base64Encoded: avatarBase64)
                let payload = StudioSavePayload(
                    catID: body["catId"] as? String,
                    name: body["name"] as? String ?? "小猫",
                    gender: body["gender"] as? String ?? "male",
                    breed: body["breed"] as? String ?? "英短蓝白",
                    coatJSON: body["coatJSON"] as? String ?? "",
                    avatarPNGData: avatarData
                )
                onSave(payload)
            } else if kind == "close" {
                onClose()
            }
        }
    }
}
