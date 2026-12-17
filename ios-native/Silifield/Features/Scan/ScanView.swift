import SwiftUI

/// Native scanning screen. Camera preview, VisionKit/AVFoundation recognition
/// and BLE provisioning are wired in the device-capability milestone.
struct ScanView: View {
    var body: some View {
        ZStack {
            LinearGradient(
                colors: [
                    Color(hex: 0x0A1712),
                    Color(hex: 0x152F25),
                    Color(hex: 0x0A1410),
                ],
                startPoint: .top,
                endPoint: .bottom
            )
            .ignoresSafeArea()

            VStack(spacing: 26) {
                Spacer(minLength: 16)

                ZStack {
                    RoundedRectangle(cornerRadius: 30, style: .continuous)
                        .fill(Color.white.opacity(0.04))
                        .frame(width: 276, height: 276)

                    Image(systemName: "qrcode.viewfinder")
                        .font(.system(size: 110, weight: .thin))
                        .foregroundStyle(.white.opacity(0.82))
                }
                .overlay(alignment: .bottom) {
                    Capsule(style: .continuous)
                        .fill(SilifieldPalette.goldLight)
                        .frame(width: 176, height: 2)
                        .shadow(color: SilifieldPalette.gold.opacity(0.9), radius: 8)
                        .offset(y: -32)
                }
                .accessibilityHidden(true)

                VStack(spacing: 10) {
                    Text("扫码配网")
                        .font(SilifieldTypography.display(30))
                        .foregroundStyle(.white)
                    Text("相机扫码、设备身份校验和 BLE 配网会在设备能力阶段接入。\n这里不会生成虚假设备或伪造连接。")
                        .font(SilifieldTypography.body(14))
                        .foregroundStyle(.white.opacity(0.62))
                        .multilineTextAlignment(.center)
                        .lineSpacing(4)
                }

                Spacer(minLength: 16)

                HStack(spacing: 8) {
                    Image(systemName: "lock.shield")
                    Text("只接受机身二维码携带的有效设备身份")
                }
                .font(SilifieldTypography.caption(12))
                .foregroundStyle(.white.opacity(0.48))
                .padding(.bottom, 20)
            }
            .padding(.horizontal, 28)
        }
        .navigationTitle("扫码")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarColorScheme(.dark, for: .navigationBar)
        .toolbarBackground(.hidden, for: .navigationBar)
        .accessibilityIdentifier("scan.placeholder")
    }
}
