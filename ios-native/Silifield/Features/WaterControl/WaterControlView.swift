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
                        app.showScan()
                    } label: {
                        Label("重新扫码配网", systemImage: "qrcode.viewfinder")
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
        record == nil || record?.product == .smartWater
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
        return "这台手机上没有找到该饮水舱的局域网凭据。请重新扫描机身二维码并完成配网；配网成功后，设备地址和凭据只保存在本机安全存储中。"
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
    @State private var confirmExchange = false
    @State private var confirmOpenDrain = false
    @State private var showUpgrade = false
    @State private var preparingUpgrade = false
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
        #if DEBUG
        if preview {
            requester = PreviewWaterLANRequester()
        } else {
            requester = WaterLANClient()
        }
        #else
        requester = WaterLANClient()
        #endif
        _model = StateObject(
            wrappedValue: WaterControlModel(
                sn: record.sn,
                credential: credential,
                requester: requester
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
                    lightSection(state)
                    waterSection(state)
                    if hasInsights(state) {
                        insightsSection(state)
                    }
                    if state.photos == true {
                        photoSection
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
        .onDisappear { model.pause() }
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
                    current: ota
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
                    ControlInfoTag(systemImage: "network", text: connectionIP)
                }

                Text(
                    isPreview
                        ? "界面预览，示例数据不会离开本机。"
                        : "局域网直连，不经过云端。请让手机与设备连接同一个 Wi-Fi。"
                )
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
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
        let canOpen = model.canControl && !preparingUpgrade && !preparingPhotos
        return VStack(alignment: .leading, spacing: 12) {
            SectionLabel(title: "监控照片", systemImage: "camera.fill")
            InsetCard {
                VStack(alignment: .leading, spacing: 12) {
                    HStack(alignment: .top, spacing: 12) {
                        Image(systemName: "camera.viewfinder")
                            .font(.system(size: 20, weight: .medium))
                            .foregroundStyle(SilifieldPalette.gold)
                            .padding(.top, 2)
                        VStack(alignment: .leading, spacing: 3) {
                            Text("抓拍饮水舱画面")
                                .font(SilifieldTypography.body(15, weight: .semibold))
                                .foregroundStyle(SilifieldPalette.ink)
                            Text("照片从饮水舱通过同一 Wi-Fi 读取，只在本机显示。")
                                .font(SilifieldTypography.caption(11))
                                .foregroundStyle(SilifieldPalette.inkMuted)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    Button {
                        Haptics.selection()
                        preparingPhotos = true
                        Task {
                            await model.pauseForUpgrade()
                            preparingPhotos = false
                            if !model.needsRetry, model.state?.photos == true {
                                showPhotos = true
                            }
                        }
                    } label: {
                        HStack(spacing: 8) {
                            if preparingPhotos {
                                ProgressView()
                                    .controlSize(.small)
                                    .tint(SilifieldPalette.ink)
                            }
                            Text(preparingPhotos ? "正在准备照片…" : "查看与抓拍")
                        }
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .disabled(!canOpen)
                    .accessibilityIdentifier("waterControl.photos")
                }
            }
        }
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
                            ? "在「文件」中选择 .waterota 签名包；通过签名和版本校验后才会开始传输。"
                            : "设备当前未满足升级条件，或有告警、循环供水未停止。请处理后再进入升级。"
                    )
                    .font(SilifieldTypography.caption(12))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)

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
