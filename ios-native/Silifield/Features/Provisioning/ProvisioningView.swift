import DeviceLink
import SilifieldCore
import SwiftUI
import UIKit

struct ProvisioningView: View {
    @EnvironmentObject private var app: AppModel
    @Environment(\.openURL) private var openURL
    @StateObject private var model: ProvisioningFlowModel
    private let payload: QrPayload

    init(
        payload: QrPayload,
        previousSSID: String?,
        wasBoundBefore: Bool,
        onBound: @escaping @MainActor (ProvisionResult, Int) -> Void
    ) {
        self.payload = payload
        _model = StateObject(
            wrappedValue: ProvisioningFlowModel(
                payload: payload,
                previousSSID: previousSSID,
                wasBoundBefore: wasBoundBefore,
                client: DeviceProvisioningClient(transport: CoreBluetoothTransport()),
                onBound: onBound
            )
        )
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                DeviceIdentityBanner(
                    payload: payload,
                    wasBoundBefore: model.wasBoundBefore
                )

                switch model.phase {
                case .idle, .connecting:
                    ConnectingStageView(model: model) {
                        app.backToScanAfterProvisioning()
                    }
                case .wifi:
                    WifiStageView(model: model)
                case .provisioning:
                    ProvisioningStageView(model: model)
                case .success:
                    ProvisioningSuccessView(
                        model: model,
                        onMothership: {
                            Haptics.success()
                            app.showMothershipAfterProvisioning()
                        },
                        onScanAgain: {
                            app.backToScanAfterProvisioning()
                        }
                    )
                case .failed:
                    ProvisioningFailureView(
                        error: model.error ?? PairingError(.connection),
                        onRetry: {
                            Haptics.selection()
                            model.retryConnection()
                        },
                        onScanAgain: {
                            app.backToScanAfterProvisioning()
                        },
                        onSettings: {
                            guard let url = URL(string: UIApplication.openSettingsURLString) else {
                                return
                            }
                            openURL(url)
                        }
                    )
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 8)
            .padding(.bottom, 36)
        }
        .background {
            SilifieldBackground()
        }
        .navigationTitle("设备配网")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(SilifieldPalette.canvas, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .task {
            model.start()
        }
        .onDisappear {
            model.stop()
            app.clearPendingProvisioning()
        }
    }
}

struct MissingProvisioningView: View {
    @EnvironmentObject private var app: AppModel

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "antenna.radiowaves.left.and.right.slash")
                .font(.system(size: 42, weight: .thin))
                .foregroundStyle(SilifieldPalette.gold)
            Text("没有待配网的设备")
                .font(SilifieldTypography.display(28))
                .foregroundStyle(SilifieldPalette.ink)
            Text("请从首页重新扫描设备机身二维码。")
                .font(SilifieldTypography.body(14))
                .foregroundStyle(SilifieldPalette.inkMuted)
            Button("返回母舰") {
                app.path = [.mothership]
            }
            .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
            .accessibilityIdentifier("provision.missing.back")
        }
        .padding(28)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background {
            SilifieldBackground()
        }
        .navigationTitle("设备配网")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct DeviceIdentityBanner: View {
    let payload: QrPayload
    let wasBoundBefore: Bool

    var body: some View {
        InsetCard {
            HStack(spacing: 14) {
                ZStack {
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .fill(
                            LinearGradient(
                                colors: payload.product?.tintColors ?? [
                                    SilifieldPalette.goldLight,
                                    SilifieldPalette.gold,
                                ],
                                startPoint: .topLeading,
                                endPoint: .bottomTrailing
                            )
                        )
                    Image(systemName: payload.product?.symbolName ?? "shippingbox")
                        .font(.system(size: 26, weight: .medium))
                        .foregroundStyle(payload.product?.tintColor ?? SilifieldPalette.clay)
                }
                .frame(width: 62, height: 62)

                VStack(alignment: .leading, spacing: 3) {
                    Text(payload.product?.displayName ?? payload.productId)
                        .font(SilifieldTypography.title(18))
                        .foregroundStyle(SilifieldPalette.ink)
                    Text("SN \(payload.sn)")
                        .font(SilifieldTypography.mono(12))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                }
                Spacer(minLength: 4)
                Text(wasBoundBefore ? "更新绑定" : "新设备")
                    .font(SilifieldTypography.caption(11, weight: .semibold))
                    .foregroundStyle(wasBoundBefore ? SilifieldPalette.moss : SilifieldPalette.clay)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(
                        Capsule(style: .continuous)
                            .fill(
                                wasBoundBefore
                                    ? SilifieldPalette.moss.opacity(0.12)
                                    : SilifieldPalette.goldLight.opacity(0.42)
                            )
                    )
            }
        }
    }
}

private struct ConnectingStageView: View {
    @ObservedObject var model: ProvisioningFlowModel
    let onCancel: () -> Void

    private let steps = [
        "寻找附近已进入配网模式的设备",
        "建立蓝牙连接",
        "核对设备型号与序列号",
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 5) {
                    Text("正在连接设备")
                        .font(SilifieldTypography.display(30))
                        .foregroundStyle(SilifieldPalette.ink)
                    Text("请让手机靠近饮水舱")
                        .font(SilifieldTypography.body(14))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                }
                Spacer()
                ProgressView()
                    .tint(SilifieldPalette.gold)
                    .padding(.top, 8)
            }

            InsetCard {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(steps.enumerated()), id: \.offset) { index, title in
                        StageStepRow(
                            title: title,
                            state: stepState(index: index, current: model.connectStep)
                        )
                        if index < steps.count - 1 {
                            Divider()
                                .overlay(SilifieldPalette.hairline)
                                .padding(.vertical, 13)
                        }
                    }
                }
            }

            Text("请确认设备已通电并进入配网模式。连接后会用机身二维码中的型号、序列号和临时 challenge 核对设备身份。")
                .font(SilifieldTypography.body(13))
                .foregroundStyle(SilifieldPalette.inkMuted)
                .lineSpacing(3)

            Button("取消连接") {
                onCancel()
            }
            .buttonStyle(SecondaryButtonStyle())
            .accessibilityIdentifier("provision.cancel")
        }
    }
}

private struct WifiStageView: View {
    @ObservedObject var model: ProvisioningFlowModel

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 5) {
                    Text("选择 WiFi")
                        .font(SilifieldTypography.display(30))
                        .foregroundStyle(SilifieldPalette.ink)
                    Text("请使用 2.4GHz WiFi，配网信息会加密发送给设备。")
                        .font(SilifieldTypography.body(13))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 8)
                Label("身份已核对", systemImage: "checkmark.shield.fill")
                    .font(SilifieldTypography.caption(11, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.moss)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(
                        Capsule(style: .continuous)
                            .fill(SilifieldPalette.moss.opacity(0.10))
                    )
            }

            networkCard
            credentialsCard

            Text("请保持设备通电，并尽量让手机与设备相距 1 米以内。")
                .font(SilifieldTypography.caption(11))
                .foregroundStyle(SilifieldPalette.inkMuted)
                .frame(maxWidth: .infinity, alignment: .center)
        }
    }

    private var networkCard: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Text("附近的 WiFi")
                        .font(SilifieldTypography.body(15, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.ink)
                    Spacer()
                    Button {
                        Haptics.selection()
                        model.rescanWifi()
                    } label: {
                        Label("重新搜索", systemImage: "arrow.clockwise")
                            .font(SilifieldTypography.caption(12, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }
                    .buttonStyle(.plain)
                    .disabled(model.isScanningWifi)
                    .accessibilityIdentifier("provision.rescanWifi")
                }

                if model.isScanningWifi {
                    HStack(spacing: 10) {
                        ProgressView()
                            .controlSize(.small)
                            .tint(SilifieldPalette.gold)
                        Text("正在让设备搜索附近的 WiFi，约需 10 秒…")
                            .font(SilifieldTypography.body(13))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }
                    .padding(.vertical, 4)
                } else if model.networks.isEmpty {
                    Text("附近没有搜索到 WiFi。可以重新搜索，或直接手动输入网络名称。")
                        .font(SilifieldTypography.body(13))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .lineSpacing(3)
                } else {
                    ScrollView(.vertical, showsIndicators: false) {
                        LazyVStack(spacing: 6) {
                            ForEach(model.networks) { network in
                                WifiNetworkRow(
                                    network: network,
                                    selected: model.ssid == network.ssid
                                ) {
                                    Haptics.selection()
                                    model.selectNetwork(network)
                                }
                            }
                        }
                    }
                    .frame(maxHeight: 246)
                }

                if let scanNote = model.scanNote, !scanNote.isEmpty {
                    Text(scanNote)
                        .font(SilifieldTypography.caption(11, weight: .medium))
                        .foregroundStyle(Color(hex: 0x9A6A2D))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private var credentialsCard: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 16) {
                Text("WiFi 信息")
                    .font(SilifieldTypography.body(15, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.ink)

                VStack(alignment: .leading, spacing: 7) {
                    Text("WiFi 名称")
                        .font(SilifieldTypography.caption(12, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                    TextField("请输入 WiFi 名称", text: $model.ssid)
                        .textFieldStyle(.plain)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .provisionFieldChrome()
                        .accessibilityIdentifier("provision.ssid")
                }

                if model.isFiveGHzHint {
                    Label(
                        "该网络看起来是 5GHz 频段，设备可能无法连接，建议改用 2.4GHz。",
                        systemImage: "info.circle"
                    )
                    .font(SilifieldTypography.caption(11, weight: .medium))
                    .foregroundStyle(Color(hex: 0x9A6A2D))
                    .fixedSize(horizontal: false, vertical: true)
                }

                VStack(alignment: .leading, spacing: 7) {
                    Text("WiFi 密码")
                        .font(SilifieldTypography.caption(12, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                    HStack(spacing: 8) {
                        Group {
                            if model.showPassword {
                                TextField("8–63 位", text: $model.password)
                            } else {
                                SecureField("8–63 位", text: $model.password)
                            }
                        }
                        .textFieldStyle(.plain)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()

                        Button {
                            model.showPassword.toggle()
                        } label: {
                            Image(systemName: model.showPassword ? "eye.slash" : "eye")
                                .font(.system(size: 15, weight: .medium))
                                .foregroundStyle(SilifieldPalette.inkMuted)
                                .frame(width: 30, height: 30)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(model.showPassword ? "隐藏密码" : "显示密码")
                        .accessibilityIdentifier("provision.passwordVisibility")
                    }
                    .provisionFieldChrome()
                    .disabled(model.isScanningWifi)
                    .opacity(model.isScanningWifi ? 0.55 : 1)
                }

                if let issue = model.credentialIssue {
                    Label(issue, systemImage: "exclamationmark.circle.fill")
                        .font(SilifieldTypography.caption(12, weight: .semibold))
                        .foregroundStyle(Color(hex: 0xA33A2E))
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("provision.credentialIssue")
                }

                Text("WiFi 配置只通过蓝牙加密发送给设备，不会上传，也不会保存密码。")
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)

                Button {
                    Haptics.selection()
                    model.submit()
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "bluetooth")
                            .font(.system(size: 15, weight: .semibold))
                        Text(model.isScanningWifi ? "正在搜索 WiFi…" : "开始配网")
                    }
                }
                .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                .disabled(!model.canSubmit)
                .accessibilityIdentifier("provision.submit")
            }
        }
    }
}

private struct ProvisioningStageView: View {
    @ObservedObject var model: ProvisioningFlowModel

    private let steps = [
        "加密发送 WiFi 配置",
        "等待设备连接路由器",
        "验证设备联网回执",
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 5) {
                    Text("正在配网")
                        .font(SilifieldTypography.display(30))
                        .foregroundStyle(SilifieldPalette.ink)
                    Text("请保持饮水舱通电，过程约需 30 秒。")
                        .font(SilifieldTypography.body(14))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                }
                Spacer()
                ProgressView()
                    .tint(SilifieldPalette.gold)
                    .padding(.top, 8)
            }

            InsetCard {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(steps.enumerated()), id: \.offset) { index, title in
                        StageStepRow(
                            title: title,
                            state: stepState(index: index, current: model.provisionStep)
                        )
                        if index < steps.count - 1 {
                            Divider()
                                .overlay(SilifieldPalette.hairline)
                                .padding(.vertical, 13)
                        }
                    }
                }
            }

            Label("正在配置网络：\(model.ssid)", systemImage: "wifi")
                .font(SilifieldTypography.body(14, weight: .semibold))
                .foregroundStyle(SilifieldPalette.ink)
                .lineLimit(2)
                .padding(.horizontal, 14)
                .padding(.vertical, 12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .fill(Color.white.opacity(0.46))
                )

            Text("配网期间请勿关闭设备或离开当前页面。密码不会显示在回执或设备记录中。")
                .font(SilifieldTypography.caption(11))
                .foregroundStyle(SilifieldPalette.inkMuted)
                .lineSpacing(2)
        }
    }
}

private struct ProvisioningSuccessView: View {
    @ObservedObject var model: ProvisioningFlowModel
    let onMothership: () -> Void
    let onScanAgain: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(spacing: 10) {
                ZStack {
                    Circle()
                        .fill(SilifieldPalette.moss.opacity(0.12))
                        .frame(width: 78, height: 78)
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 44, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.moss)
                }
                Text(model.wasBoundBefore ? "已更新绑定信息" : "配网并绑定成功")
                    .font(SilifieldTypography.display(30))
                    .foregroundStyle(SilifieldPalette.ink)
                    .multilineTextAlignment(.center)
                Text(
                    model.wasBoundBefore
                        ? "母舰中仍只保留一条这个序列号的设备记录。"
                        : "饮水舱已加入你的场域，可以在母舰里查看它。"
                )
                .font(SilifieldTypography.body(14))
                .foregroundStyle(SilifieldPalette.inkMuted)
                .multilineTextAlignment(.center)
                .lineSpacing(3)
            }
            .frame(maxWidth: .infinity)
            .padding(.top, 8)

            if let result = model.result {
                InsetCard {
                    VStack(alignment: .leading, spacing: 0) {
                        SummaryRow(title: "设备", value: model.payload.product?.displayName ?? model.payload.productId)
                        Divider().overlay(SilifieldPalette.hairline).padding(.vertical, 11)
                        SummaryRow(title: "序列号", value: model.payload.sn, monospaced: true)
                        Divider().overlay(SilifieldPalette.hairline).padding(.vertical, 11)
                        SummaryRow(title: "WiFi", value: result.ssid)
                        Divider().overlay(SilifieldPalette.hairline).padding(.vertical, 11)
                        SummaryRow(title: "局域网地址", value: result.ip, monospaced: true)
                        Divider().overlay(SilifieldPalette.hairline).padding(.vertical, 11)
                        SummaryRow(title: "完成时间", value: Self.timeText(result.boundAt))
                    }
                }
            }

            Text("设备记录已保存到本机母舰，不包含设备令牌或 WiFi 密码。")
                .font(SilifieldTypography.caption(11))
                .foregroundStyle(SilifieldPalette.inkMuted)
                .frame(maxWidth: .infinity, alignment: .center)
                .multilineTextAlignment(.center)

            Button("查看母舰") {
                onMothership()
            }
            .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
            .accessibilityIdentifier("provision.openMothership")

            Button("继续扫描另一台") {
                onScanAgain()
            }
            .buttonStyle(SecondaryButtonStyle())
            .accessibilityIdentifier("provision.scanAgain")
        }
    }

    private static func timeText(_ date: Date) -> String {
        date.formatted(
            .dateTime
                .month(.defaultDigits)
                .day(.defaultDigits)
                .hour()
                .minute()
                .locale(Locale(identifier: "zh_CN"))
        )
    }
}

private struct ProvisioningFailureView: View {
    let error: PairingError
    let onRetry: () -> Void
    let onScanAgain: () -> Void
    let onSettings: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            InsetCard {
                HStack(alignment: .top, spacing: 14) {
                    ZStack {
                        Circle()
                            .fill(Color(hex: 0xA33A2E).opacity(0.10))
                            .frame(width: 52, height: 52)
                        Image(systemName: "exclamationmark.triangle.fill")
                            .font(.system(size: 22, weight: .semibold))
                            .foregroundStyle(Color(hex: 0xA33A2E))
                    }
                    VStack(alignment: .leading, spacing: 7) {
                        Text(title(for: error.code))
                            .font(SilifieldTypography.display(27))
                            .foregroundStyle(SilifieldPalette.ink)
                        Text(error.message)
                            .font(SilifieldTypography.body(14))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                            .lineSpacing(3)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }

            if error.code == .permission || error.code == .disabled {
                Button("前往系统设置") {
                    Haptics.selection()
                    onSettings()
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("provision.openSettings")
            }

            Button("重新连接并配网") {
                onRetry()
            }
            .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
            .accessibilityIdentifier("provision.retry")

            Button("返回扫码") {
                onScanAgain()
            }
            .buttonStyle(SecondaryButtonStyle())
            .accessibilityIdentifier("provision.backToScan")
        }
    }

    private func title(for code: PairingErrorCode) -> String {
        switch code {
        case .permission: "需要蓝牙权限"
        case .disabled: "蓝牙未开启"
        case .unsupported: "不支持蓝牙配网"
        case .cancelled: "连接已取消"
        case .discovery: "未找到对应的设备"
        case .connection: "蓝牙连接失败"
        case .identity: "设备身份不匹配"
        case .disconnected: "蓝牙连接已断开"
        case .invalid: "设备回执校验失败"
        case .invalidInput: "WiFi 信息有误"
        case .profile: "设备无法保存 WiFi 配置"
        case .network: "WiFi 连接失败"
        case .timeout: "设备联网超时"
        case .send: "配置发送失败"
        }
    }
}

private struct StageStepRow: View {
    let title: String
    let state: StageStepState

    var body: some View {
        HStack(spacing: 12) {
            Group {
                switch state {
                case .done:
                    Image(systemName: "checkmark.circle.fill")
                        .foregroundStyle(SilifieldPalette.moss)
                case .current:
                    ProgressView()
                        .controlSize(.small)
                        .tint(SilifieldPalette.gold)
                case .pending:
                    Image(systemName: "circle")
                        .foregroundStyle(SilifieldPalette.inkMuted.opacity(0.35))
                }
            }
            .font(.system(size: 17, weight: .semibold))
            .frame(width: 22, height: 22)

            Text(title)
                .font(
                    SilifieldTypography.body(
                        14,
                        weight: state == .current ? .semibold : .regular
                    )
                )
                .foregroundStyle(
                    state == .pending
                        ? SilifieldPalette.inkMuted.opacity(0.62)
                        : SilifieldPalette.ink
                )
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(state.accessibilityLabel)，\(title)")
    }
}

private enum StageStepState: Equatable {
    case done
    case current
    case pending

    var accessibilityLabel: String {
        switch self {
        case .done: "已完成"
        case .current: "进行中"
        case .pending: "等待中"
        }
    }
}

private func stepState(index: Int, current: Int) -> StageStepState {
    if index < current { return .done }
    if index == current { return .current }
    return .pending
}

private struct WifiNetworkRow: View {
    let network: WifiNetwork
    let selected: Bool
    let onSelect: () -> Void

    var body: some View {
        Button(action: onSelect) {
            HStack(spacing: 10) {
                Image(systemName: "wifi")
                    .font(.system(size: 14, weight: .semibold))
                    .frame(width: 20)
                Text(network.ssid)
                    .font(SilifieldTypography.body(14, weight: selected ? .semibold : .regular))
                    .lineLimit(1)
                if network.secure {
                    Image(systemName: "lock.fill")
                        .font(.system(size: 10, weight: .semibold))
                        .opacity(0.55)
                }
                Spacer(minLength: 6)
                Text(signalLabel)
                    .font(SilifieldTypography.caption(11))
                    .opacity(0.6)
            }
            .foregroundStyle(selected ? SilifieldPalette.paper : SilifieldPalette.ink)
            .padding(.horizontal, 12)
            .frame(minHeight: 44)
            .background {
                RoundedRectangle(cornerRadius: 13, style: .continuous)
                    .fill(selected ? SilifieldPalette.deepGreen : Color.white.opacity(0.54))
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(
            "\(network.ssid)，\(network.secure ? "加密网络" : "开放网络")，信号\(signalLabel)"
        )
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityIdentifier("provision.network.\(network.ssid)")
    }

    private var signalLabel: String {
        if network.rssi >= -55 { return "强" }
        if network.rssi >= -67 { return "良好" }
        if network.rssi >= -80 { return "一般" }
        return "较弱"
    }
}

private struct SummaryRow: View {
    let title: String
    let value: String
    var monospaced = false

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(title)
                .font(SilifieldTypography.body(13))
                .foregroundStyle(SilifieldPalette.inkMuted)
            Spacer(minLength: 12)
            Text(value)
                .font(
                    monospaced
                        ? SilifieldTypography.mono(12)
                        : SilifieldTypography.body(14, weight: .medium)
                )
                .foregroundStyle(SilifieldPalette.ink)
                .multilineTextAlignment(.trailing)
                .lineLimit(2)
        }
    }
}

private struct ProvisionFieldChrome: ViewModifier {
    func body(content: Content) -> some View {
        content
            .font(SilifieldTypography.body(16))
            .foregroundStyle(SilifieldPalette.ink)
            .padding(.horizontal, 14)
            .frame(minHeight: 50)
            .background {
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(Color.white.opacity(0.82))
                    .overlay {
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .strokeBorder(SilifieldPalette.ink.opacity(0.12), lineWidth: 1)
                    }
            }
    }
}

private extension View {
    func provisionFieldChrome() -> some View {
        modifier(ProvisionFieldChrome())
    }
}
