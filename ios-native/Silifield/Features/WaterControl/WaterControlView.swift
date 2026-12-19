import DeviceLAN
import SilifieldCore
import SwiftUI
import UIKit

struct WaterControlRouteView: View {
    @EnvironmentObject private var app: AppModel
    let sn: String
    @State private var loaded = false
    @State private var record: DeviceRecord?
    @State private var credential: DeviceCredential?

    var body: some View {
        ZStack {
            SilifieldBackground()
            content
        }
        .navigationTitle("局域网控制")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) {
                Text("局域网控制")
                    .font(SilifieldTypography.title(17))
                    .foregroundStyle(SilifieldPalette.ink)
            }
        }
        .toolbarBackground(SilifieldPalette.canvas, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .onAppear { reload() }
    }

    @ViewBuilder
    private var content: some View {
        if !loaded {
            VStack(spacing: 12) {
                ProgressView()
                    .tint(SilifieldPalette.gold)
                Text("正在检查设备凭据")
                    .font(SilifieldTypography.body(13))
                    .foregroundStyle(SilifieldPalette.inkMuted)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .accessibilityIdentifier("waterControl.loading")
        } else if let record, let credential, record.product == .smartWater {
            WaterControlPanel(record: record, credential: credential)
        } else {
            unavailableView
        }
    }

    private var unavailableView: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                InsetCard {
                    VStack(alignment: .leading, spacing: 12) {
                        Image(systemName: unavailableSymbol)
                            .font(.system(size: 28, weight: .medium))
                            .foregroundStyle(SilifieldPalette.gold)
                        Text(unavailableTitle)
                            .font(SilifieldTypography.title(19))
                            .foregroundStyle(SilifieldPalette.ink)
                            .accessibilityIdentifier("waterControl.unavailable.title")
                        Text(unavailableMessage)
                            .font(SilifieldTypography.body(14))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                            .lineSpacing(4)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }

                if canRescan {
                    Button {
                        Haptics.selection()
                        app.showScan(expectedSN: sn)
                    } label: {
                        Label("重新扫码配网（\(sn)）", systemImage: "qrcode.viewfinder")
                    }
                    .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                    .accessibilityIdentifier("waterControl.rescan")
                }

                Button {
                    Haptics.selection()
                    reload()
                } label: {
                    Label("重新检查", systemImage: "arrow.clockwise")
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("waterControl.recheck")

                Button {
                    app.path = [.mothership]
                } label: {
                    Text("返回母舰")
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
                .font(SilifieldTypography.body(14, weight: .semibold))
                .foregroundStyle(SilifieldPalette.inkMuted)
                .buttonStyle(.plain)
                .accessibilityIdentifier("waterControl.backToMothership")
            }
            .padding(.horizontal, 20)
            .padding(.top, 8)
            .padding(.bottom, 36)
        }
    }

    private var canRescan: Bool {
        record?.product == .smartWater
    }

    private var unavailableSymbol: String {
        if record == nil { return "shippingbox" }
        if record?.product != .smartWater { return "wifi.slash" }
        return "wifi.slash"
    }

    private var unavailableTitle: String {
        if record == nil { return "这台设备不在本机列表中" }
        if record?.product != .smartWater { return "这台设备暂不支持局域网控制" }
        return "尚未启用局域网控制"
    }

    private var unavailableMessage: String {
        if record == nil {
            return "设备记录可能已被移除。请回到母舰并用饮水舱机身二维码重新配网。"
        }
        if record?.product != .smartWater {
            return "当前原生局域网控制只支持宠物饮水舱。"
        }
        return "这台手机上没有找到设备 \(sn) 的局域网凭据。请扫描本机（SN \(sn)）的二维码重新配网；如需新增其他设备，请前往母舰页面。"
    }

    private func reload() {
        let found = app.device(forSN: sn)
        record = found
        if let found, found.product == .smartWater {
            credential = app.lanCredential(forSN: sn)
            #if DEBUG
            if found.sn == "UI-TEST-0001",
               ProcessInfo.processInfo.arguments.contains("-lan-preview") {
                credential = DeviceCredential(
                    ip: found.ip,
                    tokenHex: String(repeating: "ab", count: 32)
                )
            }
            #endif
        } else {
            credential = nil
        }
        loaded = true
    }
}

private struct WaterControlPanel: View {
    @EnvironmentObject private var app: AppModel
    let record: DeviceRecord
    let credential: DeviceCredential
    let connectionIP: String
    let isPreview: Bool
    @StateObject private var model: WaterControlModel
    @StateObject private var cameraModel: WaterPhotoModel
    @State private var confirmExchange = false
    @State private var confirmOpenDrain = false
    @State private var showUpgrade = false
    @State private var preparingUpgrade = false
    @State private var recentUpgradedBuild: Int?
    @State private var showPhotos = false
    @State private var preparingPhotos = false

    init(record: DeviceRecord, credential: DeviceCredential) {
        self.record = record
        self.credential = credential
        connectionIP = credential.ip
        #if DEBUG
        let preview = record.sn == "UI-TEST-0001"
            && ProcessInfo.processInfo.arguments.contains("-lan-preview")
        #else
        let preview = false
        #endif
        isPreview = preview
        let requester: any WaterLANRequesting
        let photoRequester: any WaterLANPhotoCapturing
        #if DEBUG
        if preview {
            requester = PreviewWaterLANRequester()
            photoRequester = PreviewWaterLANPhotoRequester()
        } else {
            requester = WaterLANClient()
            photoRequester = WaterLANClient()
        }
        #else
        requester = WaterLANClient()
        photoRequester = WaterLANClient()
        #endif
        _model = StateObject(
            wrappedValue: WaterControlModel(
                sn: record.sn,
                credential: credential,
                requester: requester,
                cloudSync: preview ? nil : WaterCloudClient()
            )
        )
        _cameraModel = StateObject(
            wrappedValue: WaterPhotoModel(
                credential: credential,
                sn: record.sn,
                requester: photoRequester,
                streamer: preview ? nil : WaterStreamClient()
            )
        )
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                headerCard
                if isPreview {
                    previewBanner
                }
                if let error = model.lastError {
                    errorBanner(error)
                }
                statusSection
                if let state = model.state {
                    if state.photos == true {
                        photoSection
                    }
                    lightSection(state)
                    waterSection(state)
                    if hasInsights(state) {
                        insightsSection(state)
                    }
                    if let ota = state.ota {
                        upgradeSection(ota)
                    }
                } else if model.lastError != nil {
                    InsetCard {
                        Text("重新连接成功后，这里会显示灯光和水路控制。")
                            .font(SilifieldTypography.body(13))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }
                }
                footer
            }
            .padding(.horizontal, 20)
            .padding(.top, 8)
            .padding(.bottom, 36)
        }
        .background(SilifieldBackground())
        .onAppear { model.start() }
        .onDisappear {
            cameraModel.stopLiveMonitoring()
            model.pause()
        }
        .onChange(of: cameraModel.isCapturing) { capturing in
            if !capturing, !cameraModel.isMonitoring, !showPhotos, !showUpgrade {
                model.start()
            }
        }
        .onChange(of: model.state) { state in
            if let state {
                app.rememberDeviceState(sn: record.sn, flow: state.flow)
            }
        }
        .onChange(of: model.needsRetry) { needsRetry in
            if needsRetry {
                app.markDeviceUnreachable(sn: record.sn)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)) { _ in
            guard !showUpgrade, !showPhotos,
                  !preparingUpgrade, !preparingPhotos
            else { return }
            model.start()
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willResignActiveNotification)) { _ in
            cameraModel.stopLiveMonitoring()
            if !showUpgrade, !showPhotos {
                model.pause()
            }
        }
        .confirmationDialog(
            "打开排水阀？",
            isPresented: $confirmOpenDrain,
            titleVisibility: .visible
        ) {
            Button("打开排水阀", role: .destructive) {
                model.send(.drain(open: true))
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("排水阀打开后，净水箱的水会排到污水箱。请确认有人在旁照看，并在完成后关闭。")
        }
        .confirmationDialog(
            "启动换水？",
            isPresented: $confirmExchange,
            titleVisibility: .visible
        ) {
            Button("排水 60 秒，再加水 20 秒", role: .destructive) {
                model.send(.exchange(drainSeconds: 60, fillSeconds: 20))
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("换水会先打开排水阀 60 秒，再关闭排水阀并加水 20 秒。请确保净水箱有水并有足够的污水箱空间。")
        }
        .sheet(isPresented: $showUpgrade, onDismiss: { model.start() }) {
            if let ota = model.state?.ota {
                WaterUpgradeSheet(
                    credential: credential,
                    sn: record.sn,
                    current: ota,
                    onUpgradeConfirmed: { newBuild in
                        recentUpgradedBuild = newBuild
                    }
                )
            }
        }
        .sheet(isPresented: $showPhotos, onDismiss: { model.start() }) {
            WaterPhotoSheet(
                credential: credential,
                sn: record.sn,
                isPreview: isPreview
            )
        }
    }

    private var headerCard: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 14) {
                HStack(alignment: .top, spacing: 14) {
                    ZStack {
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .fill(
                                LinearGradient(
                                    colors: record.product?.tintColors ?? [
                                        SilifieldPalette.goldLight,
                                        SilifieldPalette.gold,
                                    ],
                                    startPoint: .topLeading,
                                    endPoint: .bottomTrailing
                                )
                            )
                        Image(systemName: record.product?.symbolName ?? "drop")
                            .font(.system(size: 25, weight: .medium))
                            .foregroundStyle(record.product?.tintColor ?? SilifieldPalette.clay)
                    }
                    .frame(width: 58, height: 58)

                    VStack(alignment: .leading, spacing: 3) {
                        Text(record.displayName)
                            .font(SilifieldTypography.title(17))
                            .foregroundStyle(SilifieldPalette.ink)
                        Text("SN \(record.sn)")
                            .font(SilifieldTypography.mono(11))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }

                    Spacer(minLength: 4)
                    connectionBadge
                }

                HStack(spacing: 10) {
                    ControlInfoTag(systemImage: "wifi", text: record.wifiSsid)
                    ControlInfoTag(
                        systemImage: model.syncSource == .cloud ? "icloud.fill" : "network",
                        text: model.syncSource == .cloud ? "阿里云同步" : connectionIP
                    )
                }

                if model.syncSource == .cloud {
                    HStack(spacing: 10) {
                        Text(cloudSyncHint)
                            .font(SilifieldTypography.caption(11))
                            .foregroundStyle(Color(hex: 0x2B6B7C))
                            .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 4)
                        Button("重连局域网") {
                            Haptics.selection()
                            model.retry()
                        }
                        .font(SilifieldTypography.caption(11, weight: .semibold))
                        .foregroundStyle(Color(hex: 0x2B6B7C))
                        .buttonStyle(.plain)
                    }
                } else {
                    HStack(spacing: 8) {
                        Text(
                            isPreview
                                ? "界面预览，示例数据不会离开本机。"
                                : "局域网直连可用，同时保持阿里云后台同步。"
                        )
                            .font(SilifieldTypography.caption(11))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                            .fixedSize(horizontal: false, vertical: true)
                        if model.cloudOnline == true {
                            Spacer(minLength: 4)
                            Text("云端在线")
                                .font(SilifieldTypography.caption(10, weight: .semibold))
                                .foregroundStyle(Color(hex: 0x2B6B7C))
                                .padding(.horizontal, 7)
                                .padding(.vertical, 3)
                                .background(
                                    Capsule(style: .continuous)
                                        .fill(Color(hex: 0x2B6B7C).opacity(0.12))
                                )
                        }
                    }
                }
            }
        }
    }

    private var cloudSyncHint: String {
        if model.cloudOnline == true {
            return "当前不在同一局域网，已通过阿里云持续同步饮水机状态。"
        }
        return "当前不在同一局域网，显示阿里云最近一次同步的状态。"
    }

    private var connectionBadge: some View {
        let style = connectionBadgeStyle
        return HStack(spacing: 5) {
            Circle()
                .fill(style.tint)
                .frame(width: 6, height: 6)
            Text(style.title)
                .font(SilifieldTypography.caption(11, weight: .semibold))
                .foregroundStyle(style.tint)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background {
            Capsule(style: .continuous)
                .fill(style.tint.opacity(0.10))
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("waterControl.connection")
    }

    private var connectionBadgeStyle: (title: String, tint: Color) {
        if isPreview {
            return ("预览数据", Color(hex: 0x8A5A2B))
        }
        if model.syncSource == .cloud {
            return (model.cloudOnline == true ? "云端同步" : "云端缓存", Color(hex: 0x2B6B7C))
        }
        if model.needsRetry {
            return ("状态未同步", Color(hex: 0x9A5A25))
        }
        if model.state != nil {
            return ("局域网在线", SilifieldPalette.moss)
        }
        if model.lastError != nil {
            return ("未连接", Color(hex: 0xA33A2E))
        }
        return ("正在连接", SilifieldPalette.inkMuted)
    }

    private var previewBanner: some View {
        InsetCard {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: "eye.fill")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(Color(hex: 0x8A5A2B))
                    .padding(.top, 1)
                VStack(alignment: .leading, spacing: 4) {
                    Text("界面预览")
                        .font(SilifieldTypography.body(13, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.ink)
                        .accessibilityIdentifier("waterControl.preview.title")
                    Text("当前显示和操作的是本地示例数据，没有连接真实饮水舱，也不会发送局域网指令。")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private func errorBanner(_ error: WaterLANError) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.triangle.fill")
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(Color(hex: 0xA4552E))
                .padding(.top, 1)
            VStack(alignment: .leading, spacing: 9) {
                Text(error.errorDescription ?? "局域网请求失败")
                    .font(SilifieldTypography.body(13, weight: .medium))
                    .foregroundStyle(SilifieldPalette.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if model.needsRetry {
                    Button("重试") {
                        Haptics.selection()
                        model.retry()
                    }
                    .font(SilifieldTypography.caption(12, weight: .semibold))
                    .foregroundStyle(Color(hex: 0x8A4525))
                    .padding(.horizontal, 14)
                    .padding(.vertical, 7)
                    .background {
                        Capsule(style: .continuous)
                            .fill(Color.white.opacity(0.68))
                            .overlay {
                                Capsule(style: .continuous)
                                    .strokeBorder(Color(hex: 0xA4552E).opacity(0.18), lineWidth: 1)
                            }
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("waterControl.retry")
                }
            }
            Spacer(minLength: 0)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .fill(Color(hex: 0xA4552E).opacity(0.09))
                .overlay {
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .strokeBorder(Color(hex: 0xA4552E).opacity(0.16), lineWidth: 1)
                }
        }
    }

    private var statusSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(title: "设备状态", systemImage: "waveform.path.ecg")
            if let state = model.state {
                statusCard(state)
            } else {
                InsetCard {
                    HStack(spacing: 10) {
                        if model.lastError == nil {
                            ProgressView()
                                .controlSize(.small)
                                .tint(SilifieldPalette.gold)
                            Text("正在读取设备状态…")
                        } else {
                            Image(systemName: "wifi.slash")
                                .foregroundStyle(SilifieldPalette.gold)
                            Text("还没有取得设备状态")
                        }
                    }
                    .font(SilifieldTypography.body(13, weight: .medium))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                }
                .accessibilityIdentifier("waterControl.status.empty")
            }
        }
    }

    private func statusCard(_ state: WaterLANState) -> some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 12) {
                LazyVGrid(
                    columns: [
                        GridItem(.flexible(), spacing: 10),
                        GridItem(.flexible(), spacing: 10),
                    ],
                    spacing: 10
                ) {
                    StateCell(title: "净水箱", value: state.tankLow ? "缺水" : "正常", alert: state.tankLow)
                    StateCell(title: "污水箱", value: state.dirtyFull ? "已满" : "正常", alert: state.dirtyFull)
                    StateCell(title: "清水泵", value: state.pump ? "运行" : "停止")
                    StateCell(title: "流动水", value: state.flow ? "开启" : "关闭")
                    StateCell(title: "排水阀", value: state.drainOpen ? "打开" : "关闭")
                    StateCell(
                        title: "灯光",
                        value: lightLabel(for: state),
                        alert: state.light == "alarm"
                    )
                }

                if isATK(state) {
                    Text("DNESP32S3 开发板：水路数据为模拟，指示灯为实际设备。")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(Color(hex: 0x8A5A2B))
                        .fixedSize(horizontal: false, vertical: true)
                }

                Divider()
                    .overlay(SilifieldPalette.hairline)

                HStack(spacing: 8) {
                    Text("设备运行 \(state.uptime) 秒")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                    if state.simulated == true {
                        Text("模拟数据")
                            .font(SilifieldTypography.caption(10, weight: .semibold))
                            .foregroundStyle(Color(hex: 0x8A5A2B))
                            .padding(.horizontal, 7)
                            .padding(.vertical, 3)
                            .background {
                                Capsule(style: .continuous)
                                    .fill(Color(hex: 0xC9904C).opacity(0.12))
                            }
                    }
                    Spacer(minLength: 4)
                    if let wifi = state.wifi, !wifi.isEmpty {
                        Text(wifi)
                            .font(SilifieldTypography.mono(10))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                            .lineLimit(1)
                    }
                }

                if model.needsRetry {
                    Text("这是上次同步的状态，控制已暂停。")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(Color(hex: 0x9A5A25))
                }
            }
        }
    }

    private func lightSection(_ state: WaterLANState) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(title: "指示灯", systemImage: "lightbulb.fill")
            InsetCard {
                VStack(alignment: .leading, spacing: 12) {
                    Text("选择设备指示灯的颜色和开关。")
                        .font(SilifieldTypography.body(13))
                        .foregroundStyle(SilifieldPalette.inkMuted)

                    LazyVGrid(
                        columns: Array(
                            repeating: GridItem(.flexible(), spacing: 8),
                            count: 4
                        ),
                        spacing: 8
                    ) {
                        ForEach(lightOptions(for: state)) { option in
                            lightButton(
                                option,
                                active: activeLightMode(for: state) == option.id
                            )
                        }
                    }

                    Text(isATK(state) ? "这块开发板只支持开关灯。" : "自动模式会按设备的默认规则变化。")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                }
            }
        }
    }

    private func lightButton(_ option: WaterLightOption, active: Bool) -> some View {
        Button {
            Haptics.selection()
            model.send(.light(mode: option.id))
        } label: {
            HStack(spacing: 5) {
                if let color = option.color {
                    Circle()
                        .fill(color)
                        .frame(width: 9, height: 9)
                        .overlay {
                            Circle()
                                .strokeBorder(Color.black.opacity(0.14), lineWidth: 0.5)
                        }
                } else {
                    Image(systemName: "wand.and.stars")
                        .font(.system(size: 10, weight: .semibold))
                }
                Text(option.title)
                    .font(SilifieldTypography.caption(12, weight: .semibold))
                    .lineLimit(1)
            }
            .foregroundStyle(active ? Color.white : SilifieldPalette.ink)
            .frame(maxWidth: .infinity, minHeight: 42)
            .background {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(active ? SilifieldPalette.ink : Color.white.opacity(0.52))
            }
            .overlay {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(active ? Color.clear : SilifieldPalette.hairline, lineWidth: 1)
            }
        }
        .buttonStyle(.plain)
        .disabled(!model.canControl)
        .opacity(model.canControl ? 1 : 0.45)
        .accessibilityLabel("\(option.title)灯光")
        .accessibilityValue(active ? "已选中" : "")
        .accessibilityIdentifier("waterControl.light.\(option.id)")
    }

    private func waterSection(_ state: WaterLANState) -> some View {
        let exchangeActive = state.exchange != nil
        let actionsEnabled = model.canControl && !exchangeActive

        return VStack(alignment: .leading, spacing: 12) {
            SectionLabel(title: "水路控制", systemImage: "drop.fill")
            InsetCard {
                VStack(alignment: .leading, spacing: 10) {
                    Button {
                        Haptics.selection()
                        model.send(.pump(seconds: 10))
                    } label: {
                        Label("加水 10 秒", systemImage: "plus.circle.fill")
                    }
                    .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                    .disabled(!actionsEnabled)
                    .accessibilityIdentifier("waterControl.pump10")

                    Text("短暂启动清水泵 10 秒。")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)

                    Button {
                        Haptics.selection()
                        model.send(.flow(on: !state.flow))
                    } label: {
                        Label(
                            state.flow ? "关闭流动水" : "打开流动水",
                            systemImage: "water.waves"
                        )
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .disabled(!actionsEnabled)
                    .accessibilityIdentifier("waterControl.flow")

                    Button {
                        if state.drainOpen {
                            Haptics.selection()
                            model.send(.drain(open: false))
                        } else {
                            confirmOpenDrain = true
                        }
                    } label: {
                        Label(
                            state.drainOpen ? "关闭排水阀" : "打开排水阀",
                            systemImage: "arrow.down.to.line"
                        )
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .disabled(!actionsEnabled)
                    .accessibilityIdentifier("waterControl.drain")

                    Divider()
                        .overlay(SilifieldPalette.hairline)
                        .padding(.vertical, 2)

                    if let exchange = state.exchange {
                        HStack(spacing: 8) {
                            ProgressView()
                                .controlSize(.small)
                                .tint(SilifieldPalette.gold)
                            Text(exchangeLabel(exchange))
                                .font(SilifieldTypography.body(14, weight: .semibold))
                                .foregroundStyle(SilifieldPalette.ink)
                        }
                        .frame(maxWidth: .infinity, minHeight: 48)
                        .accessibilityIdentifier("waterControl.exchange.active")
                    } else {
                        Button {
                            confirmExchange = true
                        } label: {
                            Label("启动换水", systemImage: "arrow.triangle.2.circlepath")
                        }
                        .buttonStyle(SecondaryButtonStyle())
                        .disabled(!actionsEnabled)
                        .accessibilityIdentifier("waterControl.exchange")
                    }

                    Text("换水会先排水 60 秒，排空后自动关阀并加水 20 秒。进行中会暂停水路操作。")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private var photoSection: some View {
        WaterCameraSection(
            cameraModel: cameraModel,
            canUseLAN: model.syncSource == .lan && !preparingUpgrade && !preparingPhotos && !model.needsRetry,
            preparingPhotos: preparingPhotos,
            onToggleLive: { wantLive in
                if wantLive {
                    Task {
                        await model.pauseForUpgrade()
                        cameraModel.startLiveMonitoring()
                    }
                } else {
                    cameraModel.stopLiveMonitoring()
                    model.start()
                }
            },
            onCaptureOnce: {
                Task {
                    await model.pauseForUpgrade()
                    cameraModel.capture()
                }
            },
            onFetchHistory: { id in
                Task {
                    await model.pauseForUpgrade()
                    cameraModel.fetch(id: id)
                }
            },
            onReloadList: {
                Task {
                    await model.pauseForUpgrade()
                    cameraModel.loadPhotoList()
                }
            },
            onOpenFullSheet: {
                cameraModel.stopLiveMonitoring()
                preparingPhotos = true
                Task {
                    await model.pauseForUpgrade()
                    preparingPhotos = false
                    if !model.needsRetry, model.state?.photos == true {
                        showPhotos = true
                    }
                }
            }
        )
    }

    private func upgradeSection(_ ota: WaterLANOTAStatus) -> some View {
        let eligible = ota.ready && ota.confirmed
        let canStart = eligible && model.canControl
            && !preparingUpgrade && !preparingPhotos
        return VStack(alignment: .leading, spacing: 12) {
            SectionLabel(title: "固件升级", systemImage: "arrow.up.circle.fill")
            InsetCard {
                VStack(alignment: .leading, spacing: 12) {
                    HStack(alignment: .top, spacing: 12) {
                        Image(systemName: "shippingbox.fill")
                            .font(.system(size: 20, weight: .medium))
                            .foregroundStyle(SilifieldPalette.gold)
                            .padding(.top, 2)
                        VStack(alignment: .leading, spacing: 3) {
                            Text("当前构建 \(ota.build)")
                                .font(SilifieldTypography.body(15, weight: .semibold))
                                .foregroundStyle(SilifieldPalette.ink)
                            Text("板型 \(ota.board)")
                                .font(SilifieldTypography.mono(10))
                                .foregroundStyle(SilifieldPalette.inkMuted)
                                .lineLimit(1)
                                .minimumScaleFactor(0.8)
                        }
                        Spacer(minLength: 4)
                        Text(eligible ? "可升级" : "暂不可升级")
                            .font(SilifieldTypography.caption(11, weight: .semibold))
                            .foregroundStyle(eligible ? SilifieldPalette.moss : Color(hex: 0x8A5A2B))
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background {
                                Capsule(style: .continuous)
                                    .fill((eligible ? SilifieldPalette.moss : Color(hex: 0x8A5A2B)).opacity(0.10))
                            }
                    }
                    Text(
                        eligible
                            ? "支持一键检查阿里云最新签名固件并无线升级，也可在「文件」中选择 .waterota 签名包。"
                            : "设备当前未满足升级条件，或有告警、循环供水未停止。请处理后再进入升级。"
                    )
                    .font(SilifieldTypography.caption(12))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)

                    if let upgraded = recentUpgradedBuild, upgraded == ota.build {
                        HStack(spacing: 6) {
                            Image(systemName: "checkmark.seal.fill")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(SilifieldPalette.moss)
                            Text("已成功升级至构建 \(upgraded) 并通过自检")
                                .font(SilifieldTypography.caption(12, weight: .semibold))
                                .foregroundStyle(SilifieldPalette.moss)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(
                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                .fill(SilifieldPalette.moss.opacity(0.12))
                        )
                    }

                    Button {
                        Haptics.selection()
                        preparingUpgrade = true
                        Task {
                            await model.pauseForUpgrade()
                            preparingUpgrade = false
                            if !model.needsRetry, model.state?.ota != nil {
                                showUpgrade = true
                            }
                        }
                    } label: {
                        HStack(spacing: 8) {
                            if preparingUpgrade {
                                ProgressView()
                                    .controlSize(.small)
                                    .tint(SilifieldPalette.ink)
                            }
                            Text(preparingUpgrade ? "正在准备升级…" : "固件升级")
                        }
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .disabled(!canStart)
                    .accessibilityIdentifier("waterControl.firmwareUpgrade")
                }
            }
        }
    }

    private func hasInsights(_ state: WaterLANState) -> Bool {
        state.sensors != nil || state.intake != nil || state.counters != nil
    }

    private func insightsSection(_ state: WaterLANState) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(title: "运行数据", systemImage: "chart.bar.fill")
            InsetCard {
                VStack(alignment: .leading, spacing: 14) {
                    if let sensors = state.sensors {
                        sensorReadings(sensors, state: state)
                    }
                    if let intake = state.intake {
                        if state.sensors != nil {
                            Divider().overlay(SilifieldPalette.hairline)
                        }
                        intakeReadings(intake)
                    }
                    if let counters = state.counters {
                        if state.sensors != nil || state.intake != nil {
                            Divider().overlay(SilifieldPalette.hairline)
                        }
                        counterReadings(counters)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func sensorReadings(
        _ sensors: WaterLANSensors,
        state: WaterLANState
    ) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Text("液位与流量")
                    .font(SilifieldTypography.body(14, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.ink)
                    .accessibilityIdentifier("waterControl.insights.readings")
                Spacer(minLength: 4)
                if sensors.simulated {
                    Text("仿真读数")
                        .font(SilifieldTypography.caption(10, weight: .semibold))
                        .foregroundStyle(Color(hex: 0x8A5A2B))
                        .padding(.horizontal, 7)
                        .padding(.vertical, 3)
                        .background {
                            Capsule(style: .continuous)
                                .fill(Color(hex: 0xC9904C).opacity(0.12))
                        }
                }
            }
            SensorLevelBar(
                title: "净水箱",
                value: sensors.tankLevel,
                tint: SilifieldPalette.moss,
                alert: state.tankLow
            )
            SensorLevelBar(
                title: "污水箱",
                value: sensors.dirtyLevel,
                tint: Color(hex: 0x9A6A2D),
                alert: state.dirtyFull
            )
            HStack(spacing: 6) {
                Text("饮水流量")
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                Spacer(minLength: 4)
                Text("\(compactNumber(sensors.flowRate)) ml/min")
                    .font(SilifieldTypography.body(13, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.ink)
            }
        }
    }

    @ViewBuilder
    private func intakeReadings(_ intake: WaterLANIntake) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("饮水量")
                .font(SilifieldTypography.body(14, weight: .semibold))
                .foregroundStyle(SilifieldPalette.ink)
            HStack(spacing: 10) {
                StateCell(title: "今日饮水", value: amountText(intake.todayMl))
                StateCell(title: "累计饮水", value: amountText(intake.totalMl))
            }
            HStack(spacing: 6) {
                Text("饮水 \(intake.drinks) 次")
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                Spacer(minLength: 4)
                Text(sinceText(intake.sinceDrinkSec, drinks: intake.drinks))
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
            }
            if let hourly = intake.hourly {
                VStack(alignment: .leading, spacing: 5) {
                    Text("24 小时饮水趋势")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                    WaterIntakeChart(values: hourly)
                    HStack {
                        Text("24 小时前")
                        Spacer()
                        Text("现在")
                    }
                    .font(SilifieldTypography.caption(10))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                }
            }
        }
    }

    @ViewBuilder
    private func counterReadings(_ counters: WaterLANCounters) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("设备累计")
                .font(SilifieldTypography.body(14, weight: .semibold))
                .foregroundStyle(SilifieldPalette.ink)
            Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 7) {
                GridRow {
                    Text("项目")
                    Text("次数")
                    Text("时长")
                }
                .font(SilifieldTypography.caption(10))
                .foregroundStyle(SilifieldPalette.inkMuted)
                GridRow {
                    Text("加水")
                    Text(countText(counters.pumpRuns))
                    Text(durationText(counters.pumpSeconds))
                }
                GridRow {
                    Text("排水")
                    Text(countText(counters.drainRuns))
                    Text(durationText(counters.drainSeconds))
                }
                GridRow {
                    Text("换水")
                    Text(countText(counters.exchanges))
                    Text("—")
                }
                GridRow {
                    Text("流动水")
                    Text("—")
                    Text(durationText(counters.flowSeconds))
                }
            }
            .font(SilifieldTypography.body(12, weight: .medium))
            .foregroundStyle(SilifieldPalette.ink)
            Text("累计计数来自设备，断电后仍会保留。")
                .font(SilifieldTypography.caption(10))
                .foregroundStyle(SilifieldPalette.inkMuted)
        }
    }

    private func compactNumber(_ value: Double) -> String {
        if value.rounded() == value {
            return "\(Int(value))"
        }
        return String(format: "%.1f", value)
    }

    private func amountText(_ ml: Int) -> String {
        if ml >= 1000 {
            return String(format: "%.2f L", Double(ml) / 1000)
        }
        return "\(ml) ml"
    }

    private func countText(_ value: Int?) -> String {
        guard let value else { return "—" }
        return "\(value) 次"
    }

    private func durationText(_ seconds: Int?) -> String {
        guard let seconds, seconds > 0 else { return "—" }
        if seconds < 60 {
            return "\(seconds) 秒"
        }
        let minutes = seconds / 60
        if minutes < 60 {
            return "\(minutes) 分钟"
        }
        return "\(minutes / 60) 小时 \(minutes % 60) 分"
    }

    private func sinceText(_ seconds: Int, drinks: Int) -> String {
        if drinks == 0 { return "还没有饮水记录" }
        if seconds < 60 { return "\(seconds) 秒前" }
        if seconds < 3600 { return "\(seconds / 60) 分钟前" }
        if seconds < 86_400 { return "\(seconds / 3600) 小时前" }
        return "\(seconds / 86_400) 天前"
    }

    private var footer: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    if model.isRefreshing || model.isSending {
                        ProgressView()
                            .controlSize(.small)
                            .tint(SilifieldPalette.gold)
                    }
                    Text(model.isSending ? "正在发送设备指令…" : "每 2 秒自动刷新")
                        .font(SilifieldTypography.caption(11, weight: .medium))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                    Spacer(minLength: 4)
                    if let lastUpdated = model.lastUpdated {
                        Text("更新 \(Self.timeText(lastUpdated))")
                            .font(SilifieldTypography.mono(10))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }
                }
                Text(
                    isPreview
                        ? "预览模式：状态和操作只保存在本地示例中，不会发送给任何设备。"
                        : "局域网直连，不经过云端。离开此页后停止轮询；请允许本 App 使用本地网络。"
                )
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func isATK(_ state: WaterLANState) -> Bool {
        state.board == "DNESP32S3"
    }

    private func activeLightMode(for state: WaterLANState) -> String {
        if isATK(state) {
            return state.light == "off" ? "off" : "white"
        }
        return state.lightOverride ?? "auto"
    }

    private func lightLabel(for state: WaterLANState) -> String {
        if isATK(state) {
            return state.light == "off" ? "关" : "开"
        }
        switch state.light {
        case "auto": return "自动"
        case "off": return "关"
        case "red": return "红"
        case "green": return "绿"
        case "blue": return "蓝"
        case "amber": return "琥珀"
        case "white": return "白"
        case "alarm": return "报警"
        case .some(let other): return other
        case .none: return "—"
        }
    }

    private func lightOptions(for state: WaterLANState) -> [WaterLightOption] {
        if isATK(state) {
            return [
                WaterLightOption(id: "off", title: "关", color: Color(hex: 0x9A8C7A)),
                WaterLightOption(id: "white", title: "开", color: Color(hex: 0xF6F1E5)),
            ]
        }
        return [
            WaterLightOption(id: "auto", title: "自动", color: nil),
            WaterLightOption(id: "off", title: "关", color: Color(hex: 0x9A8C7A)),
            WaterLightOption(id: "red", title: "红", color: Color(hex: 0xC95645)),
            WaterLightOption(id: "green", title: "绿", color: Color(hex: 0x5F8E5B)),
            WaterLightOption(id: "blue", title: "蓝", color: Color(hex: 0x4F7FB3)),
            WaterLightOption(id: "amber", title: "琥珀", color: Color(hex: 0xD69A42)),
            WaterLightOption(id: "white", title: "白", color: Color(hex: 0xF6F1E5)),
        ]
    }

    private func exchangeLabel(_ value: String) -> String {
        switch value {
        case "draining": return "换水中：正在排水…"
        case "filling": return "换水中：正在加水…"
        default: return "正在换水…"
        }
    }

    private static func timeText(_ date: Date) -> String {
        date.formatted(
            .dateTime
                .hour()
                .minute()
                .second()
                .locale(Locale(identifier: "zh_CN"))
        )
    }
}

private struct WaterLightOption: Identifiable {
    let id: String
    let title: String
    let color: Color?
}

private struct StateCell: View {
    let title: String
    let value: String
    var alert = false

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title)
                .font(SilifieldTypography.caption(11))
                .foregroundStyle(SilifieldPalette.inkMuted)
            HStack(spacing: 6) {
                Circle()
                    .fill(alert ? Color(hex: 0xA33A2E) : SilifieldPalette.moss)
                    .frame(width: 6, height: 6)
                Text(value)
                    .font(SilifieldTypography.body(15, weight: .semibold))
                    .foregroundStyle(alert ? Color(hex: 0xA33A2E) : SilifieldPalette.ink)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(Color.white.opacity(0.5))
                .overlay {
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(SilifieldPalette.hairline, lineWidth: 1)
                }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(title)：\(value)")
    }
}

private struct ControlInfoTag: View {
    let systemImage: String
    let text: String

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: systemImage)
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(SilifieldPalette.gold)
            Text(text)
                .font(SilifieldTypography.caption(11, weight: .medium))
                .foregroundStyle(SilifieldPalette.inkMuted)
                .lineLimit(1)
                .truncationMode(.middle)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(Color.white.opacity(0.45))
        }
    }
}

private struct SensorLevelBar: View {
    let title: String
    let value: Double
    let tint: Color
    let alert: Bool

    private var percentage: CGFloat {
        CGFloat(min(max(value, 0), 100) / 100)
    }

    private var readout: String {
        if value.rounded() == value {
            return "\(Int(value))%"
        }
        return String(format: "%.1f%%", value)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 6) {
                Text(title)
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                Spacer(minLength: 4)
                Text(readout)
                    .font(SilifieldTypography.body(13, weight: .semibold))
                    .foregroundStyle(alert ? Color(hex: 0xA33A2E) : SilifieldPalette.ink)
            }
            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule(style: .continuous)
                        .fill(SilifieldPalette.hairline)
                    Capsule(style: .continuous)
                        .fill(alert ? Color(hex: 0xA33A2E) : tint)
                        .frame(width: proxy.size.width * percentage)
                }
            }
            .frame(height: 7)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(title) \(readout)")
    }
}

private struct WaterIntakeChart: View {
    let values: [Int]

    var body: some View {
        let maximum = max(values.max() ?? 1, 1)
        HStack(alignment: .bottom, spacing: 3) {
            ForEach(values.indices, id: \.self) { index in
                let value = values[index]
                let fraction = min(max(Double(value) / Double(maximum), 0), 1)
                RoundedRectangle(cornerRadius: 1.5, style: .continuous)
                    .fill(value > 0 ? SilifieldPalette.moss.opacity(0.82) : SilifieldPalette.hairline)
                    .frame(maxWidth: .infinity)
                    .frame(height: max(3, CGFloat(fraction) * 42))
            }
        }
        .frame(height: 48, alignment: .bottom)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("今日 24 小时饮水趋势，峰值 \(maximum) 毫升")
    }
}

/// First-gen silifield-style embedded camera monitor & capture section
/// (`实时` / `历史` tabs, dark 4:3 monitor with live red badge, continuous
/// ATK-MC5640 VGA JPEG monitoring, one-tap capture, album save, and history calendar).
private struct WaterCameraSection: View {
    enum Tab: String, CaseIterable {
        case live = "实时"
        case history = "历史"
    }

    @ObservedObject var cameraModel: WaterPhotoModel
    let canUseLAN: Bool
    let preparingPhotos: Bool
    let onToggleLive: (Bool) -> Void
    let onCaptureOnce: () -> Void
    let onFetchHistory: (Int) -> Void
    let onReloadList: () -> Void
    let onOpenFullSheet: () -> Void

    @State private var tab: Tab = .live
    @State private var savedToast: String?
    @State private var decodedImage: UIImage?
    @State private var pendingDecode: WaterLANPhotoCapture?
    @State private var isDecodingFrame = false
    @State private var shutterFlash = false
    @State private var didAutoStart = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                SectionLabel(title: "摄像头监控", systemImage: "video.fill")
                Spacer()
                HStack(spacing: 2) {
                    ForEach(Tab.allCases, id: \.self) { option in
                        let active = tab == option
                        Button {
                            Haptics.selection()
                            tab = option
                            if option == .history, cameraModel.photos.isEmpty, canUseLAN {
                                onReloadList()
                            }
                        } label: {
                            Text(option.rawValue)
                                .font(SilifieldTypography.caption(12, weight: .semibold))
                                .foregroundStyle(active ? Color.white : SilifieldPalette.inkMuted)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 5)
                                .background(
                                    RoundedRectangle(cornerRadius: 7, style: .continuous)
                                        .fill(active ? Color(hex: 0x171717) : Color.clear)
                                )
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(3)
                .background(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .fill(Color(hex: 0x171717).opacity(0.06))
                )
            }

            InsetCard {
                VStack(alignment: .leading, spacing: 12) {
                    if tab == .live {
                        liveViewport
                        presetSelector
                        liveActionBar
                        if let savedToast {
                            Text(savedToast)
                                .font(SilifieldTypography.caption(11, weight: .semibold))
                                .foregroundStyle(SilifieldPalette.moss)
                        }
                        if let message = cameraModel.message {
                            Text(message)
                                .font(SilifieldTypography.caption(11))
                                .foregroundStyle(SilifieldPalette.inkMuted)
                        }
                        if !cameraModel.photos.isEmpty {
                            Divider().overlay(SilifieldPalette.hairline)
                            recentCapturesList
                        }
                    } else {
                        historyCalendarHeader
                        Divider().overlay(SilifieldPalette.hairline)
                        if cameraModel.photos.isEmpty {
                            VStack(spacing: 8) {
                                Image(systemName: "photo.on.rectangle.angled")
                                    .font(.system(size: 24, weight: .light))
                                    .foregroundStyle(SilifieldPalette.inkMuted)
                                Text(cameraModel.isLoadingList ? "正在读取设备照片清单…" : "本次开机还没有抓拍记录")
                                    .font(SilifieldTypography.caption(12))
                                    .foregroundStyle(SilifieldPalette.inkMuted)
                                if canUseLAN && !cameraModel.isLoadingList {
                                    Button("刷新清单") {
                                        Haptics.selection()
                                        onReloadList()
                                    }
                                    .font(SilifieldTypography.caption(12, weight: .semibold))
                                    .foregroundStyle(SilifieldPalette.clay)
                                    .buttonStyle(.plain)
                                }
                            }
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 14)
                        } else {
                            recentCapturesList
                        }
                    }

                    Button {
                        Haptics.selection()
                        onOpenFullSheet()
                    } label: {
                        HStack(spacing: 6) {
                            if preparingPhotos {
                                ProgressView()
                                    .controlSize(.small)
                                    .tint(SilifieldPalette.ink)
                            }
                            Text(preparingPhotos ? "正在打开监控相册…" : "查看与抓拍（全屏）")
                        }
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .disabled(!canUseLAN)
                    .accessibilityIdentifier("waterControl.photos")
                }
            }
        }
    }

    private var viewportAspect: CGFloat {
        if let capture = cameraModel.photo, capture.height > 0 {
            return CGFloat(capture.width) / CGFloat(capture.height)
        }
        return cameraModel.streamPreset == .uxga ? (4.0 / 3.0) : (16.0 / 9.0)
    }

    private var presetSelector: some View {
        HStack(spacing: 6) {
            Text("画质")
                .font(SilifieldTypography.caption(11, weight: .medium))
                .foregroundStyle(SilifieldPalette.inkMuted)
            ForEach(WaterStreamPreset.allCases, id: \.self) { preset in
                let active = cameraModel.streamPreset == preset
                Button {
                    Haptics.selection()
                    cameraModel.switchPreset(preset)
                } label: {
                    Text(preset.label)
                        .font(SilifieldTypography.caption(11, weight: active ? .semibold : .medium))
                        .foregroundStyle(active ? .white : SilifieldPalette.ink)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(
                            Capsule(style: .continuous)
                                .fill(active ? Color(hex: 0x171717) : Color.white.opacity(0.65))
                                .overlay {
                                    Capsule(style: .continuous)
                                        .strokeBorder(active ? Color.clear : SilifieldPalette.hairline, lineWidth: 1)
                                }
                        )
                }
                .buttonStyle(.plain)
                .disabled(!canUseLAN)
                .opacity(canUseLAN ? 1 : 0.45)
            }
            Spacer(minLength: 0)
        }
    }

    private var liveViewport: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(Color(hex: 0x171717))

            if let image = decodedImage {
                Image(uiImage: image)
                    .resizable()
                    .interpolation(.medium)
                    .scaledToFit()
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            } else if cameraModel.isCapturing || cameraModel.isRefreshingFrame {
                VStack(spacing: 10) {
                    ProgressView()
                        .tint(.white)
                    Text(cameraModel.totalChunks > 0
                        ? "读取画面 \(cameraModel.completedChunks)/\(cameraModel.totalChunks)"
                        : "正在建立 200W 高速监控流…")
                        .font(SilifieldTypography.caption(12))
                        .foregroundStyle(.white.opacity(0.8))
                }
            } else {
                VStack(spacing: 8) {
                    Image(systemName: cameraModel.stage == .failed ? "exclamationmark.triangle" : "camera")
                        .font(.system(size: 30, weight: .light))
                        .foregroundStyle(.white.opacity(0.65))
                    Text(
                        cameraModel.stage == .failed
                            ? (cameraModel.message ?? "摄像头启动失败，请重试")
                            : (canUseLAN ? "点击下方开启 200W 实时监控或立即抓拍" : "跨网云同步模式下仅查看状态，连入同 Wi-Fi 可看实时画面")
                    )
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(.white.opacity(0.75))
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 16)
                }
            }

            if shutterFlash {
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(Color.white.opacity(0.65))
                    .transition(.opacity)
            }

            VStack {
                HStack {
                    HStack(spacing: 5) {
                        Circle()
                            .fill(cameraModel.isMonitoring ? Color.red : Color(hex: 0x9A9A9A))
                            .frame(width: 6, height: 6)
                        Text(cameraModel.isMonitoring ? "实时" : "待机")
                            .font(SilifieldTypography.caption(10, weight: .semibold))
                            .foregroundStyle(Color(hex: 0x171717))
                        if cameraModel.isMonitoring, cameraModel.liveFPS >= 0.5 {
                            Text(String(format: "%.1f FPS", cameraModel.liveFPS))
                                .font(SilifieldTypography.mono(10))
                                .fontWeight(.semibold)
                                .foregroundStyle(Color(hex: 0xA33A2E))
                        }
                    }
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Capsule(style: .continuous).fill(Color.white.opacity(0.92)))

                    Spacer()

                    if let capture = cameraModel.photo {
                        let mpTag = (capture.width * capture.height) >= 1_800_000 ? "200W · " : ""
                        Text("\(mpTag)\(capture.width)×\(capture.height) · \(max(1, capture.data.count / 1024))KB")
                            .font(SilifieldTypography.mono(10))
                            .foregroundStyle(.white.opacity(0.92))
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(Capsule(style: .continuous).fill(Color.black.opacity(0.58)))
                    }
                }
                Spacer()
            }
            .padding(10)
        }
        .aspectRatio(viewportAspect, contentMode: .fit)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .onAppear {
            enqueueDecode(cameraModel.photo)
            if canUseLAN, !didAutoStart, tab == .live, !cameraModel.isMonitoring {
                didAutoStart = true
                onToggleLive(true)
            }
        }
        .onChange(of: canUseLAN) { ready in
            if ready, !didAutoStart, tab == .live, !cameraModel.isMonitoring {
                didAutoStart = true
                onToggleLive(true)
            }
        }
        .onChange(of: cameraModel.photo?.id) { _ in
            enqueueDecode(cameraModel.photo)
        }
    }

    private func enqueueDecode(_ capture: WaterLANPhotoCapture?) {
        guard let capture else {
            pendingDecode = nil
            decodedImage = nil
            return
        }
        pendingDecode = capture
        guard !isDecodingFrame else { return }
        drainDecodeQueue()
    }

    private func drainDecodeQueue() {
        guard let next = pendingDecode else {
            isDecodingFrame = false
            return
        }
        pendingDecode = nil
        isDecodingFrame = true
        Task.detached(priority: .userInitiated) {
            let img: UIImage?
            if let raw = WaterPhotoImageDecoder.decode(next) {
                img = raw.preparingForDisplay() ?? raw
            } else {
                img = nil
            }
            await MainActor.run {
                if let img {
                    decodedImage = img
                }
                drainDecodeQueue()
            }
        }
    }

    private var liveActionBar: some View {
        HStack(spacing: 8) {
            Button {
                Haptics.selection()
                onToggleLive(!cameraModel.isMonitoring)
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: cameraModel.isMonitoring ? "pause.fill" : "play.fill")
                        .font(.system(size: 12, weight: .semibold))
                    Text(cameraModel.isMonitoring ? "暂停监控" : "开启实时监控")
                        .font(SilifieldTypography.body(13, weight: .semibold))
                }
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity, minHeight: 42)
                .background(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(cameraModel.isMonitoring ? Color(hex: 0xA33A2E) : Color(hex: 0x171717))
                )
            }
            .buttonStyle(.plain)
            .disabled(!canUseLAN && !cameraModel.isMonitoring)
            .opacity((!canUseLAN && !cameraModel.isMonitoring) ? 0.45 : 1)
            .accessibilityIdentifier("waterControl.camera.liveToggle")

            Button {
                if cameraModel.isMonitoring, let image = decodedImage, let capture = cameraModel.photo {
                    Haptics.success()
                    withAnimation(.easeOut(duration: 0.12)) { shutterFlash = true }
                    UIImageWriteToSavedPhotosAlbum(image, nil, nil, nil)
                    savedToast = "已抓拍 \(capture.width)×\(capture.height) 高清原图并保存到手机相册"
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.18) {
                        withAnimation(.easeOut(duration: 0.2)) { shutterFlash = false }
                    }
                } else {
                    Haptics.selection()
                    onCaptureOnce()
                }
            } label: {
                HStack(spacing: 5) {
                    Image(systemName: "camera.shutter.button")
                        .font(.system(size: 13, weight: .semibold))
                    Text("抓拍")
                        .font(SilifieldTypography.body(13, weight: .semibold))
                }
                .foregroundStyle(SilifieldPalette.ink)
                .padding(.horizontal, 14)
                .frame(minHeight: 42)
                .background(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(Color.white.opacity(0.75))
                        .overlay {
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .strokeBorder(SilifieldPalette.hairline, lineWidth: 1)
                        }
                )
            }
            .buttonStyle(.plain)
            .disabled(!canUseLAN || cameraModel.isCapturing)
            .opacity((!canUseLAN || cameraModel.isCapturing) ? 0.45 : 1)
            .accessibilityIdentifier("waterControl.camera.capture")

            if let image = decodedImage {
                Button {
                    Haptics.success()
                    UIImageWriteToSavedPhotosAlbum(image, nil, nil, nil)
                    savedToast = "已保存到手机相册"
                } label: {
                    Image(systemName: "square.and.arrow.down")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.ink)
                        .frame(width: 42, height: 42)
                        .background(
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .fill(Color.white.opacity(0.75))
                                .overlay {
                                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                                        .strokeBorder(SilifieldPalette.hairline, lineWidth: 1)
                                }
                        )
                }
                .buttonStyle(.plain)
                .accessibilityLabel("保存照片到相册")
            }
        }
    }

    private var recentCapturesList: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("最近抓拍（SD 卡 / 缓存）")
                    .font(SilifieldTypography.caption(12, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                Spacer()
                if canUseLAN {
                    Button("刷新") {
                        Haptics.selection()
                        onReloadList()
                    }
                    .font(SilifieldTypography.caption(11, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.clay)
                    .buttonStyle(.plain)
                }
            }
            ForEach(cameraModel.photos) { item in
                Button {
                    Haptics.selection()
                    tab = .live
                    onFetchHistory(item.id)
                } label: {
                    HStack(spacing: 10) {
                        Image(systemName: "photo")
                            .font(.system(size: 14))
                            .foregroundStyle(SilifieldPalette.gold)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("饮水舱实拍 #\(item.id)")
                                .font(SilifieldTypography.body(13, weight: .semibold))
                                .foregroundStyle(SilifieldPalette.ink)
                            Text("开机后 \(item.uptime) 秒 · \(item.width)×\(item.height) · \(max(1, item.bytes / 1024)) KB")
                                .font(SilifieldTypography.caption(11))
                                .foregroundStyle(SilifieldPalette.inkMuted)
                        }
                        Spacer()
                        Image(systemName: cameraModel.photo?.id == item.id ? "checkmark.circle.fill" : "chevron.right")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }
                    .padding(10)
                    .background(
                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                            .fill(Color.white.opacity(0.55))
                    )
                }
                .buttonStyle(.plain)
                .disabled(!canUseLAN)
            }
        }
    }

    private var historyCalendarHeader: some View {
        let now = Date()
        let cal = Calendar.current
        let year = cal.component(.year, from: now)
        let month = cal.component(.month, from: now)
        let today = cal.component(.day, from: now)
        let weekLabels = ["一", "二", "三", "四", "五", "六", "日"]
        let firstOfMonth = cal.date(from: DateComponents(year: year, month: month, day: 1)) ?? now
        let firstWeekday = (cal.component(.weekday, from: firstOfMonth) + 5) % 7
        let range = cal.range(of: .day, in: .month, for: now) ?? (1..<31)
        let days: [Int?] = Array(repeating: nil, count: firstWeekday) + range.map { Optional($0) }

        return VStack(spacing: 8) {
            Text("\(year)年\(month)月")
                .font(SilifieldTypography.title(15))
                .foregroundStyle(SilifieldPalette.ink)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 7), spacing: 4) {
                ForEach(weekLabels, id: \.self) { w in
                    Text(w)
                        .font(SilifieldTypography.caption(10))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .frame(height: 20)
                }
                ForEach(Array(days.enumerated()), id: \.offset) { _, day in
                    if let day {
                        let isToday = day == today
                        VStack(spacing: 2) {
                            Text("\(day)")
                                .font(SilifieldTypography.caption(12, weight: isToday ? .semibold : .regular))
                                .foregroundStyle(isToday ? SilifieldPalette.ink : SilifieldPalette.inkMuted.opacity(0.6))
                            Circle()
                                .fill(isToday && !cameraModel.photos.isEmpty ? SilifieldPalette.ink : Color.clear)
                                .frame(width: 4, height: 4)
                        }
                        .frame(width: 30, height: 30)
                        .overlay {
                            if isToday {
                                Circle().strokeBorder(SilifieldPalette.ink.opacity(0.35), lineWidth: 1)
                            }
                        }
                    } else {
                        Color.clear.frame(height: 30)
                    }
                }
            }
            Text("带圆点的日期有抓拍记录")
                .font(SilifieldTypography.caption(10))
                .foregroundStyle(SilifieldPalette.inkMuted)
        }
        .padding(.vertical, 4)
    }
}
