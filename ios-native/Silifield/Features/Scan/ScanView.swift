import Combine
import PhotosUI
import SilifieldCore
import SwiftUI
import UIKit

struct ScanView: View {
    @EnvironmentObject private var app: AppModel
    let expectedSN: String?
    @StateObject private var model: ScanModel
    @State private var pickerItem: PhotosPickerItem?
    @State private var showPhotoPicker = false
    @State private var scanLineMoves = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.openURL) private var openURL

    init(expectedSN: String? = nil) {
        self.expectedSN = expectedSN
        _model = StateObject(wrappedValue: ScanModel(expectedSN: expectedSN))
    }

    var body: some View {
        ZStack {
            Color(hex: 0x07130F)
                .ignoresSafeArea()

            cameraContent

            VStack(spacing: 0) {
                LinearGradient(
                    colors: [Color.black.opacity(0.62), .clear],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: 170)

                Spacer(minLength: 0)

                LinearGradient(
                    colors: [.clear, Color.black.opacity(0.72)],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: 230)
            }
            .ignoresSafeArea()
            .allowsHitTesting(false)

            overlayContent

            if let message = model.message {
                Text(message)
                    .font(SilifieldTypography.body(13, weight: .semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(
                        Capsule(style: .continuous)
                            .fill(Color(hex: 0xA33A2E).opacity(0.94))
                    )
                    .padding(.top, 14)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .accessibilityIdentifier("scan.message")
            }
        }
        .animation(.easeInOut(duration: 0.2), value: model.message)
        .navigationTitle(expectedSN == nil ? "扫码" : "重新配网")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarColorScheme(.dark, for: .navigationBar)
        .toolbarBackground(.hidden, for: .navigationBar)
        .task {
            await model.prepareCamera()
        }
        .task(id: pickerItem) {
            guard let item = pickerItem else { return }
            if let data = try? await item.loadTransferable(type: Data.self) {
                await model.handleImageData(data)
            } else {
                model.showInvalidImage()
            }
            pickerItem = nil
        }
        .photosPicker(
            isPresented: $showPhotoPicker,
            selection: $pickerItem,
            matching: .images,
            preferredItemEncoding: .current
        )
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)) { _ in
            model.refreshCameraState()
        }
        .sheet(item: $model.recognized, onDismiss: {
            model.resumeScanning()
        }) { payload in
            ScannedDeviceSheet(payload: payload) {
                app.beginProvisioning(payload: payload, expectedSN: expectedSN)
            }
        }
        .onAppear {
            scanLineMoves = !reduceMotion
        }
    }

    @ViewBuilder
    private var cameraContent: some View {
        switch model.cameraState {
        case .ready:
            QRDataScannerView(
                isScanning: model.isScanning,
                onCode: { model.accept($0) },
                onUnavailable: { model.markUnavailable() }
            )
            .ignoresSafeArea()
            .accessibilityIdentifier("scan.camera")
        case .checking:
            VStack(spacing: 14) {
                ProgressView()
                    .tint(.white)
                Text("正在准备相机")
                    .font(SilifieldTypography.body(14))
                    .foregroundStyle(.white.opacity(0.65))
            }
        case .denied, .unavailable, .unsupported:
            cameraFallback
        }
    }

    private var cameraFallback: some View {
        VStack(spacing: 18) {
            Spacer(minLength: 40)

            ZStack {
                Circle()
                    .fill(Color.white.opacity(0.06))
                    .frame(width: 138, height: 138)
                Circle()
                    .strokeBorder(Color.white.opacity(0.14), lineWidth: 1)
                    .frame(width: 138, height: 138)
                Image(systemName: fallbackSymbol)
                    .font(.system(size: 52, weight: .thin))
                    .foregroundStyle(.white.opacity(0.82))
            }
            .accessibilityHidden(true)

            VStack(spacing: 8) {
                Text(fallbackTitle)
                    .font(SilifieldTypography.display(26))
                    .foregroundStyle(.white)
                Text(fallbackMessage)
                    .font(SilifieldTypography.body(14))
                    .foregroundStyle(.white.opacity(0.6))
                    .multilineTextAlignment(.center)
                    .lineSpacing(4)
                    .padding(.horizontal, 18)
            }

            if model.cameraState == .denied {
                Button {
                    guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
                    openURL(url)
                } label: {
                    Label("前往设置", systemImage: "gearshape")
                }
                .buttonStyle(SoftGlassButtonStyle())
                .accessibilityIdentifier("scan.openSettings")
            }

            Spacer(minLength: 40)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityIdentifier("scan.cameraFallback")
    }

    private var overlayContent: some View {
        VStack(spacing: 0) {
            if model.cameraState == .ready {
                Text(expectedSN.map { "请扫描设备 SN \($0) 的机身二维码" } ?? "将设备机身二维码放入取景框")
                    .font(SilifieldTypography.caption(12, weight: .semibold))
                    .foregroundStyle(.white.opacity(0.82))
                    .padding(.horizontal, 14)
                    .padding(.vertical, 8)
                    .background(
                        Capsule(style: .continuous)
                            .fill(Color.black.opacity(0.34))
                            .overlay {
                                Capsule(style: .continuous)
                                    .strokeBorder(Color.white.opacity(0.14), lineWidth: 1)
                            }
                    )
                    .padding(.top, 14)

                Spacer(minLength: 0)

                ScannerFinderOverlay(scanLineMoves: scanLineMoves)
                    .accessibilityHidden(true)

                Spacer(minLength: 0)
            } else {
                Spacer(minLength: 0)
            }

            VStack(spacing: 12) {
                photoPicker

                Text("二维码只在本机识别，用于核对设备身份")
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(.white.opacity(0.46))
            }
            .padding(.bottom, 24)
        }
        .padding(.horizontal, 24)
    }

    private var photoPicker: some View {
        Button {
            showPhotoPicker = true
        } label: {
            Label("从相册选择二维码", systemImage: "photo.on.rectangle")
                .font(SilifieldTypography.body(14, weight: .semibold))
                .foregroundStyle(.white)
                .frame(minHeight: 48)
                .padding(.horizontal, 20)
                .background {
                    Capsule(style: .continuous)
                        .fill(Color.black.opacity(0.42))
                        .overlay {
                            Capsule(style: .continuous)
                                .strokeBorder(Color.white.opacity(0.24), lineWidth: 1)
                        }
                }
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("scan.photoLibrary")
    }

    private var fallbackSymbol: String {
        switch model.cameraState {
        case .denied:
            "camera.fill"
        case .unsupported:
            "qrcode.viewfinder"
        case .unavailable:
            "exclamationmark.triangle"
        case .checking, .ready:
            "qrcode.viewfinder"
        }
    }

    private var fallbackTitle: String {
        switch model.cameraState {
        case .denied:
            "相机权限未开启"
        case .unsupported:
            "当前设备不支持实时扫码"
        case .unavailable:
            "实时扫码暂不可用"
        case .checking, .ready:
            ""
        }
    }

    private var fallbackMessage: String {
        switch model.cameraState {
        case .denied:
            "请在系统设置中允许访问相机，或从相册选择设备二维码图片。"
        case .unsupported:
            "仍可从相册选择设备二维码图片，读取机身身份。"
        case .unavailable:
            "请稍后重试，或从相册选择设备二维码图片。"
        case .checking, .ready:
            ""
        }
    }
}

private struct ScannerFinderOverlay: View {
    let scanLineMoves: Bool

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 30, style: .continuous)
                .fill(Color.black.opacity(0.06))
                .overlay {
                    RoundedRectangle(cornerRadius: 30, style: .continuous)
                        .strokeBorder(Color.white.opacity(0.15), lineWidth: 1)
                }

            ScannerCorners()
                .stroke(
                    Color.white.opacity(0.94),
                    style: StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round)
                )

            Capsule(style: .continuous)
                .fill(
                    LinearGradient(
                        colors: [
                            SilifieldPalette.gold.opacity(0.04),
                            SilifieldPalette.goldLight,
                            SilifieldPalette.gold.opacity(0.04),
                        ],
                        startPoint: .leading,
                        endPoint: .trailing
                    )
                )
                .frame(width: 194, height: 2)
                .shadow(color: SilifieldPalette.gold.opacity(0.9), radius: 9)
                .offset(y: scanLineMoves ? 94 : -94)
                .animation(
                    scanLineMoves
                        ? .easeInOut(duration: 1.9).repeatForever(autoreverses: true)
                        : .default,
                    value: scanLineMoves
                )
                .mask {
                    RoundedRectangle(cornerRadius: 30, style: .continuous)
                        .frame(width: 260, height: 260)
                }
        }
        .frame(width: 260, height: 260)
    }
}

private struct ScannerCorners: Shape {
    func path(in rect: CGRect) -> Path {
        let radius: CGFloat = 30
        let length: CGFloat = 46
        var path = Path()

        path.move(to: CGPoint(x: rect.minX, y: rect.minY + length))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.minY + radius))
        path.addQuadCurve(
            to: CGPoint(x: rect.minX + radius, y: rect.minY),
            control: CGPoint(x: rect.minX, y: rect.minY)
        )
        path.addLine(to: CGPoint(x: rect.minX + length, y: rect.minY))

        path.move(to: CGPoint(x: rect.maxX - length, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX - radius, y: rect.minY))
        path.addQuadCurve(
            to: CGPoint(x: rect.maxX, y: rect.minY + radius),
            control: CGPoint(x: rect.maxX, y: rect.minY)
        )
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY + length))

        path.move(to: CGPoint(x: rect.maxX, y: rect.maxY - length))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - radius))
        path.addQuadCurve(
            to: CGPoint(x: rect.maxX - radius, y: rect.maxY),
            control: CGPoint(x: rect.maxX, y: rect.maxY)
        )
        path.addLine(to: CGPoint(x: rect.maxX - length, y: rect.maxY))

        path.move(to: CGPoint(x: rect.minX + length, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX + radius, y: rect.maxY))
        path.addQuadCurve(
            to: CGPoint(x: rect.minX, y: rect.maxY - radius),
            control: CGPoint(x: rect.minX, y: rect.maxY)
        )
        path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY - length))

        return path
    }
}

private struct ScannedDeviceSheet: View {
    @Environment(\.dismiss) private var dismiss
    let payload: QrPayload
    let onConnect: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack(alignment: .top, spacing: 14) {
                    ZStack {
                        RoundedRectangle(cornerRadius: 20, style: .continuous)
                            .fill(
                                LinearGradient(
                                    colors: payload.product?.tintColors ?? [
                                        Color(hex: 0xE3ECDF),
                                        Color(hex: 0xC8D9C5),
                                    ],
                                    startPoint: .topLeading,
                                    endPoint: .bottomTrailing
                                )
                            )
                        Image(systemName: payload.product?.symbolName ?? "shippingbox")
                            .font(.system(size: 32, weight: .medium))
                            .foregroundStyle(payload.product?.tintColor ?? SilifieldPalette.clay)
                    }
                    .frame(width: 82, height: 82)

                    VStack(alignment: .leading, spacing: 4) {
                        Text("机身二维码校验通过")
                            .font(SilifieldTypography.caption(12, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.moss)
                        Text(payload.product?.displayName ?? payload.productId)
                            .font(SilifieldTypography.display(30))
                            .foregroundStyle(SilifieldPalette.ink)
                        Text("SN \(payload.sn)")
                            .font(SilifieldTypography.mono(12))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }
                    Spacer(minLength: 0)
                }

                InsetCard {
                    HStack(alignment: .top, spacing: 12) {
                        Image(systemName: "info.circle")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.gold)
                        Text(connectionNote)
                            .font(SilifieldTypography.body(13))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                            .lineSpacing(3)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }

                if supportsProvisioning {
                    Button {
                        Haptics.selection()
                        onConnect()
                        dismiss()
                    } label: {
                        HStack(spacing: 8) {
                            Image(systemName: "antenna.radiowaves.left.and.right")
                                .font(.system(size: 15, weight: .semibold))
                            Text("连接并配网")
                        }
                    }
                    .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                    .accessibilityIdentifier("scan.connect")
                }

                Button {
                    Haptics.selection()
                    dismiss()
                } label: {
                    HStack(spacing: 8) {
                        Text("继续扫描")
                        Image(systemName: "viewfinder")
                            .font(.system(size: 14, weight: .semibold))
                    }
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("scan.continue")
            }
            .padding(24)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(SilifieldBackground())
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .preferredColorScheme(.light)
    }

    private var supportsProvisioning: Bool {
        payload.product == .smartWater
    }

    private var connectionNote: String {
        if supportsProvisioning {
            return "接下来会寻找广播名与机身序列号一致的饮水舱，读取 INFO 核对型号与临时 challenge，再把 WiFi 配置加密发送给设备。身份核对通过之前不会登记设备。"
        }
        return "已核对设备机身身份。当前原生配网通道先支持饮水舱，其余产品的原生连接将在后续接入；不会自动创建设备或伪造连接。"
    }
}
