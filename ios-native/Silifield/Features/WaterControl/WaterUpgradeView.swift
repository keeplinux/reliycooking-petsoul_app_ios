import DeviceLAN
import SwiftUI
import UIKit
import UniformTypeIdentifiers

struct WaterUpgradeSheet: View {
    @Environment(\.dismiss) private var dismiss
    let current: WaterLANOTAStatus
    @StateObject private var model: WaterUpgradeModel
    @State private var showImporter = false

    init(
        credential: DeviceCredential,
        sn: String,
        current: WaterLANOTAStatus
    ) {
        self.current = current
        _model = StateObject(
            wrappedValue: WaterUpgradeModel(
                credential: credential,
                sn: sn,
                current: current,
                uploader: WaterOTAClient(),
                statusClient: WaterLANClient()
            )
        )
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    summaryCard
                    stageContent
                }
                .padding(.horizontal, 20)
                .padding(.top, 8)
                .padding(.bottom, 36)
            }
            .background(SilifieldBackground())
            .navigationTitle("固件升级")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(SilifieldPalette.canvas, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if !model.isLocked {
                        Button("关闭") { dismiss() }
                            .font(SilifieldTypography.body(14, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.ink)
                            .accessibilityIdentifier("waterUpgrade.close")
                    }
                }
            }
        }
        .interactiveDismissDisabled(model.isLocked)
        .fileImporter(
            isPresented: $showImporter,
            allowedContentTypes: [.data],
            onCompletion: handleImport
        )
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didEnterBackgroundNotification)) { _ in
            if model.stage == .uploading {
                model.cancelTransfer()
            }
        }
    }

    private var summaryCard: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .top, spacing: 12) {
                    ZStack {
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .fill(SilifieldPalette.goldLight.opacity(0.55))
                        Image(systemName: "arrow.up.circle.fill")
                            .font(.system(size: 23, weight: .medium))
                            .foregroundStyle(SilifieldPalette.clay)
                    }
                    .frame(width: 50, height: 50)

                    VStack(alignment: .leading, spacing: 3) {
                        Text("宠物饮水舱固件")
                            .font(SilifieldTypography.title(17))
                            .foregroundStyle(SilifieldPalette.ink)
                        Text("SN \(model.sn)")
                            .font(SilifieldTypography.mono(11))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }
                    Spacer(minLength: 4)
                    stageBadge
                }

                Divider()
                    .overlay(SilifieldPalette.hairline)

                HStack(spacing: 10) {
                    VersionChip(
                        title: "升级前",
                        value: "\(current.build)"
                    )
                    if let target = model.target {
                        VersionChip(
                            title: "目标",
                            value: "\(target.header.build)"
                        )
                    }
                }

                if let target = model.target {
                    Text("\(sizeText(target.header.size)) · SHA-256 \(target.header.sha256.prefix(12))…")
                        .font(SilifieldTypography.mono(10))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .lineLimit(1)
                }
            }
        }
    }

    private var stageBadge: some View {
        let style = stageBadgeStyle
        return Text(style.title)
            .font(SilifieldTypography.caption(11, weight: .semibold))
            .foregroundStyle(style.tint)
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background {
                Capsule(style: .continuous)
                    .fill(style.tint.opacity(0.10))
            }
            .accessibilityIdentifier("waterUpgrade.badge")
    }

    private var stageBadgeStyle: (title: String, tint: Color) {
        switch model.stage {
        case .idle: return ("等待选包", SilifieldPalette.inkMuted)
        case .confirm: return ("等待确认", SilifieldPalette.clay)
        case .uploading: return ("传输中", Color(hex: 0x8A5A2B))
        case .checking: return ("校验中", Color(hex: 0x8A5A2B))
        case .pending: return ("等待确认", Color(hex: 0x8A5A2B))
        case .done: return ("升级成功", SilifieldPalette.moss)
        case .failed: return ("未升级", Color(hex: 0xA33A2E))
        }
    }

    @ViewBuilder
    private var stageContent: some View {
        switch model.stage {
        case .idle:
            idleContent
        case .confirm:
            confirmContent
        case .uploading:
            uploadingContent
        case .checking:
            checkingContent
        case .pending:
            pendingContent
        case .done:
            doneContent
        case .failed:
            failedContent
        }
    }

    private var idleContent: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 12) {
                Text("选择签名升级包")
                    .font(SilifieldTypography.title(18))
                    .foregroundStyle(SilifieldPalette.ink)
                    .accessibilityIdentifier("waterUpgrade.idle.title")
                Text("在「文件」中选择 .waterota 签名包。请保持手机与饮水舱连接同一个 Wi-Fi，升级过程中让 App 留在前台。")
                    .font(SilifieldTypography.body(13))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .lineSpacing(3)
                Button {
                    Haptics.selection()
                    showImporter = true
                } label: {
                    Label("选择升级包", systemImage: "folder")
                }
                .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                .accessibilityIdentifier("waterUpgrade.pick")
                Text("先在本机验证签名、型号和版本；错误或旧版本不会发送到设备。")
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
            }
        }
    }

    private var confirmContent: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 12) {
                Text("确认升级")
                    .font(SilifieldTypography.title(18))
                    .foregroundStyle(SilifieldPalette.ink)
                    .accessibilityIdentifier("waterUpgrade.confirm.title")
                Text("签名已验证。升级会暂停循环供水并重启设备。请保持供电，让 App 留在前台。")
                    .font(SilifieldTypography.body(13))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .lineSpacing(3)
                if let target = model.target {
                    Text("目标版本 \(target.header.build) · \(sizeText(target.header.size))")
                        .font(SilifieldTypography.body(14, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.ink)
                }
                Button {
                    Haptics.mediumImpact()
                    model.startTransfer()
                } label: {
                    Label("确认升级", systemImage: "arrow.up.circle.fill")
                }
                .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                .accessibilityIdentifier("waterUpgrade.confirm")
                Button("取消升级") {
                    dismiss()
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("waterUpgrade.cancel")
            }
        }
    }

    private var uploadingContent: some View {
        let total = max(model.totalSize, 1)
        let offset = min(model.confirmedOffset, total)
        let percent = Int((Double(offset) / Double(total) * 100).rounded())

        return InsetCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .firstTextBaseline) {
                    Text("正在传输固件")
                        .font(SilifieldTypography.title(18))
                        .foregroundStyle(SilifieldPalette.ink)
                        .accessibilityIdentifier("waterUpgrade.uploading.title")
                    Spacer()
                    Text("\(percent)%")
                        .font(SilifieldTypography.body(14, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.clay)
                }
                ProgressView(value: Double(offset), total: Double(total))
                    .tint(SilifieldPalette.gold)
                    .accessibilityIdentifier("waterUpgrade.progress")
                Text(uploadStatus(offset: offset, total: total))
                    .font(SilifieldTypography.body(13, weight: .medium))
                    .foregroundStyle(SilifieldPalette.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if offset < total {
                    Button("取消传输") {
                        Haptics.selection()
                        model.cancelTransfer()
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .disabled(model.isCancelling)
                    .accessibilityIdentifier("waterUpgrade.cancelTransfer")
                }
                Text("请保持供电，不要离开此页。COMMIT 发出后不会重发。")
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var checkingContent: some View {
        InsetCard {
            HStack(alignment: .top, spacing: 12) {
                ProgressView()
                    .tint(SilifieldPalette.gold)
                VStack(alignment: .leading, spacing: 8) {
                    Text("等待设备重启")
                        .font(SilifieldTypography.title(18))
                        .foregroundStyle(SilifieldPalette.ink)
                        .accessibilityIdentifier("waterUpgrade.checking.title")
                    Text(model.message ?? "等待设备重新连接…")
                        .font(SilifieldTypography.body(13))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                    Text("正在重启和自检。确认目标版本后才会显示升级成功。")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private var pendingContent: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 12) {
                Image(systemName: "clock.arrow.circlepath")
                    .font(.system(size: 26, weight: .medium))
                    .foregroundStyle(Color(hex: 0x8A5A2B))
                Text("尚未确认升级结果")
                    .font(SilifieldTypography.title(18))
                    .foregroundStyle(SilifieldPalette.ink)
                    .accessibilityIdentifier("waterUpgrade.pending.title")
                Text(model.message ?? "请检查设备电源和同一 Wi-Fi 下的连接。")
                    .font(SilifieldTypography.body(13))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
                Button {
                    Haptics.selection()
                    model.requery()
                } label: {
                    Label("重新查询版本", systemImage: "arrow.clockwise")
                }
                .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                .accessibilityIdentifier("waterUpgrade.requery")
                Button("返回控制页") {
                    dismiss()
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("waterUpgrade.dismiss")
                Text("重新查询不会再次发送固件。")
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
            }
        }
    }

    private var doneContent: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 12) {
                Image(systemName: "checkmark.seal.fill")
                    .font(.system(size: 28, weight: .medium))
                    .foregroundStyle(SilifieldPalette.moss)
                Text("升级完成")
                    .font(SilifieldTypography.title(18))
                    .foregroundStyle(SilifieldPalette.ink)
                    .accessibilityIdentifier("waterUpgrade.done.title")
                Text(model.message ?? "升级成功。")
                    .font(SilifieldTypography.body(13))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
                Button("返回控制页") {
                    dismiss()
                }
                .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                .accessibilityIdentifier("waterUpgrade.finish")
            }
        }
    }

    private var failedContent: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 12) {
                Image(systemName: "exclamationmark.triangle.fill")
                    .font(.system(size: 26, weight: .medium))
                    .foregroundStyle(Color(hex: 0xA33A2E))
                Text("升级未完成")
                    .font(SilifieldTypography.title(18))
                    .foregroundStyle(SilifieldPalette.ink)
                    .accessibilityIdentifier("waterUpgrade.failed.title")
                Text(model.message ?? "操作中断，请返回控制页核对设备状态。")
                    .font(SilifieldTypography.body(13))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
                Button("重新选择升级包") {
                    Haptics.selection()
                    model.resetToIdle()
                    showImporter = true
                }
                .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                .accessibilityIdentifier("waterUpgrade.chooseAgain")
                Button("返回控制页") {
                    dismiss()
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("waterUpgrade.back")
                Text("如果设备已经重启，请先返回控制页读取版本，再决定是否重试。")
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func uploadStatus(offset: Int, total: Int) -> String {
        if model.isCancelling {
            return "正在取消…"
        }
        if offset >= total {
            return "正在校验固件，请勿断电…"
        }
        if offset == 0 {
            return "正在检查设备状态并准备传输…"
        }
        let percent = Int((Double(offset) / Double(max(total, 1)) * 100).rounded())
        return "传输中 \(percent)%"
    }

    private func handleImport(_ result: Result<URL, Error>) {
        switch result {
        case .failure(let error):
            if (error as? CocoaError)?.code == .userCancelled { return }
            model.reportSelectionError(error)
        case .success(let url):
            let scoped = url.startAccessingSecurityScopedResource()
            defer {
                if scoped { url.stopAccessingSecurityScopedResource() }
            }
            do {
                let package = try WaterOTAPackage.load(from: url)
                if model.select(package) {
                    Haptics.selection()
                }
            } catch {
                model.reportSelectionError(error)
            }
        }
    }

    private func sizeText(_ bytes: Int) -> String {
        String(format: "%.2f MiB", Double(bytes) / 1_048_576)
    }
}

private struct VersionChip: View {
    let title: String
    let value: String

    var body: some View {
        HStack(spacing: 6) {
            Text(title)
                .font(SilifieldTypography.caption(11))
                .foregroundStyle(SilifieldPalette.inkMuted)
            Text(value)
                .font(SilifieldTypography.body(15, weight: .semibold))
                .foregroundStyle(SilifieldPalette.ink)
        }
        .padding(.horizontal, 11)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            RoundedRectangle(cornerRadius: 11, style: .continuous)
                .fill(Color.white.opacity(0.46))
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(title)版本 \(value)")
    }
}
