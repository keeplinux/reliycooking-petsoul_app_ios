import DeviceLAN
import SwiftUI
import UIKit
import UniformTypeIdentifiers

struct WaterUpgradeSheet: View {
    @Environment(\.dismiss) private var dismiss
    let current: WaterLANOTAStatus
    let onUpgradeConfirmed: ((Int) -> Void)?
    @StateObject private var model: WaterUpgradeModel
    @State private var showImporter = false

    init(
        credential: DeviceCredential,
        sn: String,
        current: WaterLANOTAStatus,
        onUpgradeConfirmed: ((Int) -> Void)? = nil
    ) {
        self.current = current
        self.onUpgradeConfirmed = onUpgradeConfirmed
        _model = StateObject(
            wrappedValue: WaterUpgradeModel(
                credential: credential,
                sn: sn,
                current: current,
                uploader: WaterOTAClient(),
                statusClient: WaterLANClient(),
                cloudSync: WaterCloudClient()
            )
        )
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    summaryCard
                    UpgradePipelineStepper(stage: model.stage)
                    stageContent
                        .transition(.opacity.combined(with: .scale(scale: 0.98)))
                }
                .animation(.spring(response: 0.36, dampingFraction: 0.85), value: model.stage)
                .padding(.horizontal, 20)
                .padding(.top, 8)
                .padding(.bottom, 36)
            }
            .background(SilifieldBackground())
            .navigationTitle("固件升级")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    Text("固件升级")
                        .font(SilifieldTypography.title(17))
                        .foregroundStyle(SilifieldPalette.ink)
                }
            }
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
        .onChange(of: model.stage) { stage in
            if stage == .done, let newBuild = model.confirmedBuild {
                Haptics.success()
                onUpgradeConfirmed?(newBuild)
            } else if stage == .failed {
                Haptics.mediumImpact()
            }
        }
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
                            .fill(
                                model.stage == .done
                                    ? SilifieldPalette.moss.opacity(0.18)
                                    : SilifieldPalette.goldLight.opacity(0.55)
                            )
                        Image(systemName: model.stage == .done ? "checkmark.seal.fill" : "arrow.up.circle.fill")
                            .font(.system(size: 23, weight: .medium))
                            .foregroundStyle(model.stage == .done ? SilifieldPalette.moss : SilifieldPalette.clay)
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
                        title: model.stage == .done ? "升级前" : "当前构建",
                        value: "v\(current.build)"
                    )
                    if let target = model.target {
                        Image(systemName: "arrow.right")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(model.stage == .done ? SilifieldPalette.moss : SilifieldPalette.clay)
                        VersionChip(
                            title: model.stage == .done ? "已生效" : "目标构建",
                            value: "v\(target.header.build)",
                            highlighted: model.stage == .done
                        )
                    } else if let cloudBuild = model.cloudReleaseBuild, cloudBuild > current.build {
                        Image(systemName: "arrow.right")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(SilifieldPalette.clay)
                        VersionChip(
                            title: "云端最新",
                            value: "v\(cloudBuild)"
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
        return HStack(spacing: 5) {
            if model.isLocked {
                ProgressView()
                    .controlSize(.mini)
                    .tint(style.tint)
            }
            Text(style.title)
                .font(SilifieldTypography.caption(11, weight: .semibold))
                .foregroundStyle(style.tint)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background {
            Capsule(style: .continuous)
                .fill(style.tint.opacity(0.12))
        }
        .accessibilityIdentifier("waterUpgrade.badge")
    }

    private var stageBadgeStyle: (title: String, tint: Color) {
        switch model.stage {
        case .idle: return ("准备就绪", SilifieldPalette.inkMuted)
        case .downloading: return ("云端拉取", Color(hex: 0x2B6B7C))
        case .upToDate: return ("已是最新", SilifieldPalette.moss)
        case .confirm: return ("等待确认", SilifieldPalette.clay)
        case .uploading: return ("无线传输", Color(hex: 0x8A5A2B))
        case .checking: return ("重启自检", Color(hex: 0x8A5A2B))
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
        case .downloading:
            downloadingContent
        case .upToDate:
            upToDateContent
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
                Text("检查并安装固件")
                    .font(SilifieldTypography.title(18))
                    .foregroundStyle(SilifieldPalette.ink)
                    .accessibilityIdentifier("waterUpgrade.idle.title")
                Text("可直接从阿里云拉取最新 P-256 签名固件，或在「文件」中选择 .waterota 升级包。升级过程约 20~40 秒，请保持手机与饮水舱在同一 Wi-Fi。")
                    .font(SilifieldTypography.body(13))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .lineSpacing(3)
                Button {
                    Haptics.selection()
                    model.checkAndDownloadCloudRelease()
                } label: {
                    Label("检查阿里云最新固件", systemImage: "icloud.and.arrow.down")
                }
                .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                .disabled(model.isCheckingCloud)
                .accessibilityIdentifier("waterUpgrade.cloudCheck")

                Button {
                    Haptics.selection()
                    showImporter = true
                } label: {
                    Label("从「文件」选择升级包", systemImage: "folder")
                }
                .buttonStyle(SecondaryButtonStyle())
                .disabled(model.isCheckingCloud)
                .accessibilityIdentifier("waterUpgrade.pick")
                Text("本机先验签 P-256 数字签名、板型与构建号；通过校验后才允许无线写入备用分区。")
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
            }
        }
    }

    private var downloadingContent: some View {
        let total = max(model.downloadTotal, 1)
        let received = min(model.downloadReceived, total)
        let progress = model.downloadTotal > 0 ? Double(received) / Double(total) : 0

        return InsetCard {
            VStack(spacing: 16) {
                UpgradeProgressRing(
                    progress: progress,
                    indeterminate: model.downloadTotal == 0,
                    accent: Color(hex: 0x2B6B7C),
                    icon: "icloud.and.arrow.down",
                    subtitle: model.downloadTotal > 0
                        ? "\(sizeText(received)) / \(sizeText(total))"
                        : "连接阿里云…"
                )
                VStack(spacing: 6) {
                    Text("正在拉取并校验云端固件")
                        .font(SilifieldTypography.title(17))
                        .foregroundStyle(SilifieldPalette.ink)
                    Text(model.message ?? "正在从阿里云下载签名固件…")
                        .font(SilifieldTypography.body(13))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .multilineTextAlignment(.center)
                }
                AnimatedShimmerBar(
                    progress: model.downloadTotal > 0 ? progress : 0.35,
                    tint: Color(hex: 0x2B6B7C)
                )
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
        }
    }

    private var upToDateContent: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 12) {
                    ZStack {
                        Circle()
                            .fill(SilifieldPalette.moss.opacity(0.14))
                            .frame(width: 48, height: 48)
                        Image(systemName: "checkmark.circle.fill")
                            .font(.system(size: 26, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.moss)
                    }
                    VStack(alignment: .leading, spacing: 3) {
                        Text("当前已是最新固件")
                            .font(SilifieldTypography.title(18))
                            .foregroundStyle(SilifieldPalette.ink)
                        Text("运行中：构建 \(current.build) · 防回滚自检已通过")
                            .font(SilifieldTypography.caption(12))
                            .foregroundStyle(SilifieldPalette.moss)
                    }
                }
                Text(model.message ?? "你的饮水舱已运行阿里云最新正式固件，无需重复升级。")
                    .font(SilifieldTypography.body(13))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
                Button("返回控制页") {
                    dismiss()
                }
                .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                Button("从「文件」手动选包") {
                    Haptics.selection()
                    model.resetToIdle()
                    showImporter = true
                }
                .buttonStyle(SecondaryButtonStyle())
            }
        }
    }

    private var confirmContent: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 8) {
                    Image(systemName: "checkmark.shield.fill")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.moss)
                    Text("签名校验通过，确认升级")
                        .font(SilifieldTypography.title(18))
                        .foregroundStyle(SilifieldPalette.ink)
                        .accessibilityIdentifier("waterUpgrade.confirm.title")
                }
                Text("升级会将新固件加密写入备用分区并在校验通过后自动重启。若新固件异常，设备会自动回退至原版本。")
                    .font(SilifieldTypography.body(13))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .lineSpacing(3)
                if let target = model.target {
                    HStack(spacing: 8) {
                        Text("构建 \(current.build)")
                            .font(SilifieldTypography.mono(13))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                        Image(systemName: "arrow.right")
                            .font(.system(size: 12, weight: .bold))
                            .foregroundStyle(SilifieldPalette.clay)
                        Text("构建 \(target.header.build)")
                            .font(SilifieldTypography.mono(13))
                            .fontWeight(.bold)
                            .foregroundStyle(SilifieldPalette.ink)
                        Spacer()
                        Text(sizeText(target.header.size))
                            .font(SilifieldTypography.mono(11))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }
                    .padding(12)
                    .background(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .fill(Color.white.opacity(0.55))
                    )
                }
                if let notes = model.cloudReleaseNotes, !notes.isEmpty {
                    Text("更新说明：\(notes)")
                        .font(SilifieldTypography.caption(12))
                        .foregroundStyle(SilifieldPalette.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Button {
                    Haptics.mediumImpact()
                    model.startTransfer()
                } label: {
                    Label("立即无线升级", systemImage: "arrow.up.circle.fill")
                }
                .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                .accessibilityIdentifier("waterUpgrade.confirm")
                Button("暂不升级") {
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
        let progress = Double(offset) / Double(total)
        let speedText = model.transferBytesPerSec > 1024
            ? String(format: "%.0f KB/s", model.transferBytesPerSec / 1024)
            : "准备中…"

        return InsetCard {
            VStack(spacing: 16) {
                UpgradeProgressRing(
                    progress: progress,
                    indeterminate: offset == 0,
                    accent: SilifieldPalette.clay,
                    icon: "wave.3.right",
                    subtitle: "\(sizeText(offset)) / \(sizeText(total))"
                )

                VStack(spacing: 6) {
                    Text(offset >= total ? "正在校验闪存镜像…" : "正在无线写入固件")
                        .font(SilifieldTypography.title(18))
                        .foregroundStyle(SilifieldPalette.ink)
                        .accessibilityIdentifier("waterUpgrade.uploading.title")
                    HStack(spacing: 10) {
                        Text(uploadStatus(offset: offset, total: total))
                            .font(SilifieldTypography.body(13, weight: .medium))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                        Text("·")
                            .foregroundStyle(SilifieldPalette.inkMuted)
                        Text(speedText)
                            .font(SilifieldTypography.mono(12))
                            .foregroundStyle(SilifieldPalette.clay)
                    }
                }

                AnimatedShimmerBar(progress: progress, tint: SilifieldPalette.gold)
                    .accessibilityIdentifier("waterUpgrade.progress")

                if offset < total {
                    Button("取消传输") {
                        Haptics.selection()
                        model.cancelTransfer()
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .disabled(model.isCancelling)
                    .accessibilityIdentifier("waterUpgrade.cancelTransfer")
                }
                Text("请保持饮水舱供电且 App 留在前台，COMMIT 发出后将自动重启切换分区。")
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
        }
    }

    private var checkingContent: some View {
        InsetCard {
            VStack(spacing: 16) {
                UpgradeCheckingRadar(elapsedSeconds: model.checkingElapsedSec)

                VStack(spacing: 6) {
                    Text("设备重启与自检中")
                        .font(SilifieldTypography.title(18))
                        .foregroundStyle(SilifieldPalette.ink)
                        .accessibilityIdentifier("waterUpgrade.checking.title")
                    Text(model.message ?? "正在等待设备重新连接并确认新版本…")
                        .font(SilifieldTypography.body(13))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }

                VStack(alignment: .leading, spacing: 8) {
                    MilestoneRow(done: true, active: false, text: "固件写入完成并通过整包 SHA-256 校验")
                    MilestoneRow(
                        done: model.checkingElapsedSec >= 4,
                        active: model.checkingElapsedSec < 4,
                        text: "设备自动重启并切换到新 OTA 分区"
                    )
                    MilestoneRow(
                        done: false,
                        active: model.checkingElapsedSec >= 4,
                        text: "重连 Wi-Fi 并确认新版本防回滚自检"
                    )
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(Color.white.opacity(0.5))
                )
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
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
        let newBuild = model.confirmedBuild ?? model.target?.header.build ?? current.build
        return InsetCard {
            VStack(spacing: 16) {
                UpgradeDoneCelebration()

                VStack(spacing: 6) {
                    Text("固件升级成功！")
                        .font(SilifieldTypography.title(20))
                        .foregroundStyle(SilifieldPalette.ink)
                        .accessibilityIdentifier("waterUpgrade.done.title")
                    Text(model.message ?? "新版本已通过自检并稳定运行。")
                        .font(SilifieldTypography.body(13))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }

                HStack(spacing: 12) {
                    VStack(spacing: 2) {
                        Text("升级前")
                            .font(SilifieldTypography.caption(10))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                        Text("构建 \(current.build)")
                            .font(SilifieldTypography.mono(14))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }
                    Image(systemName: "arrow.right.circle.fill")
                        .font(.system(size: 20))
                        .foregroundStyle(SilifieldPalette.moss)
                    VStack(spacing: 2) {
                        Text("当前已生效")
                            .font(SilifieldTypography.caption(10, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.moss)
                        Text("构建 \(newBuild)")
                            .font(SilifieldTypography.mono(15))
                            .fontWeight(.bold)
                            .foregroundStyle(SilifieldPalette.moss)
                    }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
                .background(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .fill(SilifieldPalette.moss.opacity(0.10))
                        .overlay(
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .strokeBorder(SilifieldPalette.moss.opacity(0.28), lineWidth: 1)
                        )
                )

                Button("完成并返回控制页") {
                    dismiss()
                }
                .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                .accessibilityIdentifier("waterUpgrade.finish")
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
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
                Button {
                    Haptics.selection()
                    model.resetToIdle()
                    model.checkAndDownloadCloudRelease()
                } label: {
                    Label("重新检查阿里云固件", systemImage: "icloud.and.arrow.down")
                }
                .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                Button("从「文件」重新选包") {
                    Haptics.selection()
                    model.resetToIdle()
                    showImporter = true
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("waterUpgrade.chooseAgain")
                Button("返回控制页") {
                    dismiss()
                }
                .font(SilifieldTypography.body(13, weight: .semibold))
                .foregroundStyle(SilifieldPalette.inkMuted)
                .frame(maxWidth: .infinity, minHeight: 40)
                .buttonStyle(.plain)
                .accessibilityIdentifier("waterUpgrade.back")
                Text("如果设备已经重启，请先返回控制页确认版本号，再决定是否重试。")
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
            return "正在握手并擦除备用分区…"
        }
        let percent = Int((Double(offset) / Double(max(total, 1)) * 100).rounded())
        return "已传输 \(percent)%"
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

private struct UpgradePipelineStepper: View {
    let stage: WaterUpgradeStage

    private let labels = ["拉取校验", "无线传输", "写入重启", "升级完成"]

    private var activeIndex: Int {
        switch stage {
        case .idle, .downloading, .confirm, .upToDate: return 0
        case .uploading: return 1
        case .checking, .pending: return 2
        case .done: return 4
        case .failed: return -1
        }
    }

    var body: some View {
        HStack(spacing: 0) {
            ForEach(0..<labels.count, id: \.self) { index in
                let completed = activeIndex > index
                let active = activeIndex == index && stage != .idle
                VStack(spacing: 6) {
                    ZStack {
                        Circle()
                            .fill(
                                completed ? SilifieldPalette.moss
                                    : active ? SilifieldPalette.clay
                                    : Color.white.opacity(0.65)
                            )
                            .frame(width: 24, height: 24)
                            .overlay {
                                Circle()
                                    .strokeBorder(
                                        completed || active ? Color.clear : SilifieldPalette.hairline,
                                        lineWidth: 1
                                    )
                            }
                        if completed {
                            Image(systemName: "checkmark")
                                .font(.system(size: 11, weight: .bold))
                                .foregroundStyle(.white)
                        } else {
                            Text("\(index + 1)")
                                .font(SilifieldTypography.mono(11))
                                .fontWeight(.semibold)
                                .foregroundStyle(active ? .white : SilifieldPalette.inkMuted)
                        }
                    }
                    Text(labels[index])
                        .font(SilifieldTypography.caption(10, weight: active || completed ? .semibold : .regular))
                        .foregroundStyle(completed ? SilifieldPalette.moss : active ? SilifieldPalette.ink : SilifieldPalette.inkMuted)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity)

                if index < labels.count - 1 {
                    Rectangle()
                        .fill(activeIndex > index ? SilifieldPalette.moss : SilifieldPalette.hairline)
                        .frame(height: 2)
                        .padding(.bottom, 18)
                        .animation(.easeInOut(duration: 0.35), value: activeIndex)
                }
            }
        }
        .padding(.horizontal, 6)
    }
}

private struct UpgradeProgressRing: View {
    let progress: Double
    let indeterminate: Bool
    let accent: Color
    let icon: String
    let subtitle: String

    @State private var pulse = false
    @State private var spin = false

    private var clamped: Double { min(max(progress, 0), 1) }

    var body: some View {
        ZStack {
            Circle()
                .stroke(accent.opacity(pulse ? 0.18 : 0.05), lineWidth: 14)
                .frame(width: 132, height: 132)
                .scaleEffect(pulse ? 1.08 : 0.96)
                .animation(.easeInOut(duration: 1.4).repeatForever(autoreverses: true), value: pulse)

            Circle()
                .stroke(SilifieldPalette.hairline, lineWidth: 9)
                .frame(width: 120, height: 120)

            if indeterminate {
                Circle()
                    .trim(from: 0, to: 0.28)
                    .stroke(accent, style: StrokeStyle(lineWidth: 9, lineCap: .round))
                    .frame(width: 120, height: 120)
                    .rotationEffect(.degrees(spin ? 360 : 0))
                    .animation(.linear(duration: 1.0).repeatForever(autoreverses: false), value: spin)
            } else {
                Circle()
                    .trim(from: 0, to: clamped)
                    .stroke(
                        AngularGradient(
                            colors: [accent.opacity(0.65), accent],
                            center: .center
                        ),
                        style: StrokeStyle(lineWidth: 9, lineCap: .round)
                    )
                    .frame(width: 120, height: 120)
                    .rotationEffect(.degrees(-90))
                    .animation(.easeOut(duration: 0.22), value: clamped)
            }

            VStack(spacing: 3) {
                Image(systemName: icon)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(accent)
                Text(indeterminate ? "…" : "\(Int((clamped * 100).rounded()))%")
                    .font(SilifieldTypography.mono(22))
                    .fontWeight(.bold)
                    .foregroundStyle(SilifieldPalette.ink)
                    .contentTransition(.numericText())
                Text(subtitle)
                    .font(SilifieldTypography.mono(9))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .lineLimit(1)
            }
        }
        .onAppear {
            pulse = true
            spin = true
        }
    }
}

private struct AnimatedShimmerBar: View {
    let progress: Double
    let tint: Color
    @State private var phase: CGFloat = -0.5

    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width * min(max(progress, 0.04), 1.0)
            ZStack(alignment: .leading) {
                Capsule(style: .continuous)
                    .fill(SilifieldPalette.hairline)
                Capsule(style: .continuous)
                    .fill(tint)
                    .frame(width: w)
                    .overlay {
                        LinearGradient(
                            colors: [.clear, .white.opacity(0.45), .clear],
                            startPoint: .leading,
                            endPoint: .trailing
                        )
                        .frame(width: max(40, w * 0.45))
                        .offset(x: phase * max(w, 80))
                    }
                    .clipShape(Capsule(style: .continuous))
                    .animation(.easeOut(duration: 0.2), value: progress)
            }
        }
        .frame(height: 8)
        .onAppear {
            withAnimation(.linear(duration: 1.3).repeatForever(autoreverses: false)) {
                phase = 1.2
            }
        }
    }
}

private struct UpgradeCheckingRadar: View {
    let elapsedSeconds: Int
    @State private var ripple = false
    @State private var spin = false

    var body: some View {
        ZStack {
            ForEach(0..<2, id: \.self) { idx in
                Circle()
                    .stroke(SilifieldPalette.gold.opacity(ripple ? 0.0 : 0.45), lineWidth: 2)
                    .frame(width: 72, height: 72)
                    .scaleEffect(ripple ? 1.85 : 0.85)
                    .animation(
                        .easeOut(duration: 1.8)
                            .repeatForever(autoreverses: false)
                            .delay(Double(idx) * 0.9),
                        value: ripple
                    )
            }

            Circle()
                .fill(SilifieldPalette.goldLight.opacity(0.55))
                .frame(width: 72, height: 72)

            Image(systemName: "arrow.triangle.2.circlepath")
                .font(.system(size: 28, weight: .semibold))
                .foregroundStyle(SilifieldPalette.clay)
                .rotationEffect(.degrees(spin ? 360 : 0))
                .animation(.linear(duration: 2.2).repeatForever(autoreverses: false), value: spin)
        }
        .frame(height: 112)
        .overlay(alignment: .bottom) {
            Text("已等待 \(elapsedSeconds) 秒")
                .font(SilifieldTypography.mono(11))
                .foregroundStyle(SilifieldPalette.clay)
                .padding(.horizontal, 10)
                .padding(.vertical, 3)
                .background(Capsule().fill(Color.white.opacity(0.8)))
        }
        .onAppear {
            ripple = true
            spin = true
        }
    }
}

private struct MilestoneRow: View {
    let done: Bool
    let active: Bool
    let text: String

    var body: some View {
        HStack(spacing: 8) {
            if done {
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 14))
                    .foregroundStyle(SilifieldPalette.moss)
            } else if active {
                ProgressView()
                    .controlSize(.mini)
                    .tint(SilifieldPalette.clay)
                    .frame(width: 14, height: 14)
            } else {
                Circle()
                    .strokeBorder(SilifieldPalette.hairline, lineWidth: 1.5)
                    .frame(width: 14, height: 14)
            }
            Text(text)
                .font(SilifieldTypography.caption(12, weight: active ? .semibold : .regular))
                .foregroundStyle(done || active ? SilifieldPalette.ink : SilifieldPalette.inkMuted)
        }
    }
}

private struct UpgradeDoneCelebration: View {
    @State private var appeared = false
    @State private var halo = false

    var body: some View {
        ZStack {
            Circle()
                .stroke(SilifieldPalette.moss.opacity(halo ? 0.0 : 0.45), lineWidth: 3)
                .frame(width: 78, height: 78)
                .scaleEffect(halo ? 1.8 : 0.9)
                .animation(.easeOut(duration: 1.4).repeatForever(autoreverses: false), value: halo)

            Circle()
                .fill(SilifieldPalette.moss.opacity(0.14))
                .frame(width: 78, height: 78)
                .scaleEffect(appeared ? 1.0 : 0.4)

            Image(systemName: "checkmark.seal.fill")
                .font(.system(size: 42, weight: .semibold))
                .foregroundStyle(SilifieldPalette.moss)
                .scaleEffect(appeared ? 1.0 : 0.3)
                .rotationEffect(.degrees(appeared ? 0 : -22))
        }
        .frame(height: 110)
        .onAppear {
            withAnimation(.spring(response: 0.48, dampingFraction: 0.56)) {
                appeared = true
            }
            halo = true
        }
    }
}

private struct VersionChip: View {
    let title: String
    let value: String
    var highlighted = false

    var body: some View {
        HStack(spacing: 6) {
            Text(title)
                .font(SilifieldTypography.caption(11))
                .foregroundStyle(highlighted ? SilifieldPalette.moss : SilifieldPalette.inkMuted)
            Text(value)
                .font(SilifieldTypography.body(15, weight: .semibold))
                .foregroundStyle(highlighted ? SilifieldPalette.moss : SilifieldPalette.ink)
        }
        .padding(.horizontal, 11)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            RoundedRectangle(cornerRadius: 11, style: .continuous)
                .fill(highlighted ? SilifieldPalette.moss.opacity(0.12) : Color.white.opacity(0.46))
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(title)版本 \(value)")
    }
}
