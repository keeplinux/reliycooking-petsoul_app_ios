import SwiftUI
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
        context.coordinator.setActive(isActive)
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
            state: Binding<PlanetWebLoadState>,
            token: Int,
            active: Bool
        ) {
            self.webView = webView
            self.state = state
            targetURL = url
            loadedToken = token
            self.active = active
            startLoading(url)
        }

        func reload() {
            guard let url = targetURL else { return }
            loadedToken = (loadedToken ?? -1) + 1
            startLoading(url)
        }

        func setActive(_ active: Bool) {
            guard self.active != active else { return }
            self.active = active
            if pageIsReady {
                sendActiveState()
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
            state?.wrappedValue = .loading
            webView.reload()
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
            state?.wrappedValue = .failed(error.localizedDescription)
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
                        self.state?.wrappedValue = .ready
                        self.sendActiveState()
                        self.startMetricsLoggingIfNeeded()
                        self.startCatPickIfNeeded()
                        self.probeTask = nil
                        return
                    case "error":
                        self.pageIsReady = false
                        self.state?.wrappedValue = .failed(
                            "Web 3D 控制器报告加载错误，请重新载入。"
                        )
                        self.probeTask = nil
                        return
                    default:
                        if Date() > deadline {
                            self.state?.wrappedValue = .failed(
                                "等待 Web 3D 星球初始化超时。"
                            )
                            self.probeTask = nil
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
                    self.metricsLogger.info(
                        "Web 3D metrics fps=\(fps) p95=\(p95) calls=\(calls) triangles=\(triangles) geometries=\(geometries) textures=\(textures) loadedBytes=\(loaded) residents=\(residents) active=\(self.active)"
                    )
                    self.appendMetricsFile(metrics)
                }
            }
        }
    }
}
