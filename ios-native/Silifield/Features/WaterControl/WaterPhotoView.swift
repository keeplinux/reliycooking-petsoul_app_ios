import DeviceLAN
import SwiftUI
import UIKit

struct WaterPhotoSheet: View {
    @Environment(\.dismiss) private var dismiss
    let sn: String
    let isPreview: Bool
    @StateObject private var model: WaterPhotoModel

    init(credential: DeviceCredential, sn: String, isPreview: Bool = false) {
        self.sn = sn
        self.isPreview = isPreview
        let requester: any WaterLANPhotoCapturing
        #if DEBUG
        requester = isPreview
            ? PreviewWaterLANPhotoRequester()
            : WaterLANClient()
        #else
        requester = WaterLANClient()
        #endif
        _model = StateObject(
            wrappedValue: WaterPhotoModel(
                credential: credential,
                sn: sn,
                requester: requester
            )
        )
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if isPreview {
                        previewBanner
                    }
                    photoCard
                    actionCard
                    historyCard
                }
                .padding(.horizontal, 20)
                .padding(.top, 8)
                .padding(.bottom, 36)
            }
            .background(SilifieldBackground())
            .navigationTitle("监控照片")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    Text("监控照片")
                        .font(SilifieldTypography.title(17))
                        .foregroundStyle(SilifieldPalette.ink)
                }
            }
            .toolbarBackground(SilifieldPalette.canvas, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if !model.isCapturing {
                        Button("关闭") { dismiss() }
                            .font(SilifieldTypography.body(14, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.ink)
                            .accessibilityIdentifier("waterPhoto.close")
                    }
                }
            }
        }
        .interactiveDismissDisabled(model.isCapturing)
        .onAppear { model.loadPhotoList() }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didEnterBackgroundNotification)) { _ in
            if model.isCapturing {
                model.cancel()
            }
        }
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
                        .foregroundStyle(Color(hex: 0x6B431F))
                        .accessibilityIdentifier("waterPhoto.preview.title")
                    Text("这是本机生成的示例照片，不代表已连接设备，也不是真实抓拍。")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(Color(hex: 0x6B431F))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private var photoCard: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .top, spacing: 12) {
                    Image(systemName: "camera.viewfinder")
                        .font(.system(size: 22, weight: .medium))
                        .foregroundStyle(SilifieldPalette.gold)
                    VStack(alignment: .leading, spacing: 3) {
                        Text("饮水舱监控画面")
                            .font(SilifieldTypography.title(17))
                            .foregroundStyle(SilifieldPalette.ink)
                        Text("SN \(sn)")
                            .font(SilifieldTypography.mono(11))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }
                    Spacer(minLength: 4)
                }
                photoArea
                Text("照片在饮水舱本机生成，只传输到这台手机显示，不会上传。")
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    @ViewBuilder
    private var photoArea: some View {
        if model.isCapturing {
            VStack(spacing: 12) {
                ProgressView()
                    .tint(SilifieldPalette.gold)
                Text("正在读取监控照片…")
                    .font(SilifieldTypography.body(14, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.ink)
                if model.totalChunks > 0 {
                    Text("已接收 \(model.completedChunks) / \(model.totalChunks) 段")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 230)
            .background {
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .fill(Color.white.opacity(0.42))
            }
            .accessibilityIdentifier("waterPhoto.capturing")
        } else if let image = decodedImage {
            Image(uiImage: image)
                .resizable()
                .interpolation(.high)
                .scaledToFit()
                .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                .overlay {
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .strokeBorder(SilifieldPalette.hairline, lineWidth: 1)
                }
                .accessibilityLabel("饮水舱监控照片")
                .accessibilityIdentifier("waterPhoto.image")
        } else {
            VStack(spacing: 10) {
                Image(systemName: model.stage == .failed
                    ? "exclamationmark.triangle"
                    : "camera")
                    .font(.system(size: 28, weight: .medium))
                    .foregroundStyle(SilifieldPalette.gold)
                Text(photoPlaceholderText)
                    .font(SilifieldTypography.body(13, weight: .medium))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity, minHeight: 230)
            .background {
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .fill(Color.white.opacity(0.42))
                    .overlay {
                        RoundedRectangle(cornerRadius: 18, style: .continuous)
                            .strokeBorder(SilifieldPalette.hairline, lineWidth: 1)
                    }
            }
            .accessibilityIdentifier("waterPhoto.placeholder")
        }
    }

    private var photoPlaceholderText: String {
        if model.stage == .failed {
            return model.message ?? "抓拍失败，请稍后再试。"
        }
        if model.stage == .ready {
            return "照片格式无法显示，请重新抓拍。"
        }
        return "还没有监控照片"
    }

    private var actionCard: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 10) {
                if model.isCapturing {
                    Button("取消抓拍") {
                        Haptics.selection()
                        model.cancel()
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .accessibilityIdentifier("waterPhoto.cancel")
                    Text("正在取消。等待当前分段回执完成后会停止读取。")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    Button {
                        Haptics.selection()
                        model.capture()
                    } label: {
                        Label(
                            model.photo == nil ? "抓拍监控照片" : "重新抓拍",
                            systemImage: "camera.viewfinder"
                        )
                    }
                    .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                    .disabled(model.isLoadingList)
                    .accessibilityIdentifier("waterPhoto.capture")
                    Text("抓拍需要设备处于同一 Wi-Fi 且保持在线。照片只在本机显示。")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private var historyCard: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .top, spacing: 10) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("设备里的照片")
                            .font(SilifieldTypography.body(15, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.ink)
                        Text("按设备开机时长列出，点一张可读取。")
                            .font(SilifieldTypography.caption(11))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }
                    Spacer(minLength: 4)
                    if model.isLoadingList {
                        ProgressView()
                            .controlSize(.small)
                            .tint(SilifieldPalette.gold)
                    } else {
                        Button {
                            Haptics.selection()
                            model.loadPhotoList()
                        } label: {
                            Image(systemName: "arrow.clockwise")
                                .font(.system(size: 14, weight: .semibold))
                                .frame(width: 32, height: 32)
                        }
                        .foregroundStyle(SilifieldPalette.ink)
                        .disabled(model.isCapturing)
                        .accessibilityLabel("刷新照片清单")
                        .accessibilityIdentifier("waterPhoto.reloadList")
                    }
                }

                if model.photos.isEmpty {
                    Text(listEmptyText)
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("waterPhoto.listState")
                } else {
                    VStack(spacing: 8) {
                        ForEach(model.photos) { summary in
                            historyRow(summary)
                        }
                    }
                    if let listMessage = model.listMessage {
                        Text(listMessage)
                            .font(SilifieldTypography.caption(11))
                            .foregroundStyle(Color(hex: 0xA4552E))
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityIdentifier("waterPhoto.listError")
                    }
                }
            }
        }
    }

    private var listEmptyText: String {
        if model.isLoadingList {
            return "正在读取照片清单…"
        }
        if let listMessage = model.listMessage {
            return listMessage
        }
        return "设备还没有可读取的照片。"
    }

    private func historyRow(_ summary: WaterLANPhotoSummary) -> some View {
        Button {
            Haptics.selection()
            model.fetch(id: summary.id)
        } label: {
            HStack(spacing: 10) {
                Image(systemName: "photo")
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(SilifieldPalette.gold)
                    .frame(width: 24)
                VStack(alignment: .leading, spacing: 2) {
                    Text("开机后 \(summary.uptime) 秒")
                        .font(SilifieldTypography.body(13, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.ink)
                    Text("\(summary.width)×\(summary.height) · \(summary.bytes) 字节")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                }
                Spacer(minLength: 4)
                Image(systemName: model.photo?.id == summary.id
                    ? "checkmark.circle.fill"
                    : "chevron.right")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.inkMuted)
            }
            .padding(10)
            .background {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(Color.white.opacity(0.42))
            }
        }
        .buttonStyle(.plain)
        .disabled(model.isCapturing || model.isLoadingList)
        .accessibilityIdentifier("waterPhoto.item.\(summary.id)")
    }

    private var decodedImage: UIImage? {
        guard let capture = model.photo else { return nil }
        return WaterPhotoImageDecoder.decode(capture)
    }
}

enum WaterPhotoImageDecoder {
    static func decode(_ capture: WaterLANPhotoCapture) -> UIImage? {
        if capture.isJPEG {
            guard let image = UIImage(data: capture.data),
                  let cgImage = image.cgImage,
                  cgImage.width > 0,
                  cgImage.height > 0
            else {
                return nil
            }
            return image
        }
        guard let rgba = try? WaterLANPhotoDecoder.decodeRGB565RLE(
                capture.data,
                width: capture.width,
                height: capture.height
            ),
            let provider = CGDataProvider(data: rgba as CFData),
            let cgImage = CGImage(
                width: capture.width,
                height: capture.height,
                bitsPerComponent: 8,
                bitsPerPixel: 32,
                bytesPerRow: capture.width * 4,
                space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGBitmapInfo(
                    rawValue: CGImageAlphaInfo.premultipliedLast.rawValue
                ),
                provider: provider,
                decode: nil,
                shouldInterpolate: true,
                intent: .defaultIntent
            )
        else {
            return nil
        }
        return UIImage(cgImage: cgImage)
    }
}
