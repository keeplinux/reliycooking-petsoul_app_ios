import SwiftUI

struct MothershipView: View {
    @EnvironmentObject private var app: AppModel
    @State private var confirmSignOut = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 26) {
                accountCard
                petsSection
                devicesSection
                aboutSection
                signOutButton
            }
            .padding(.horizontal, 20)
            .padding(.top, 8)
            .padding(.bottom, 36)
        }
        .background {
            SilifieldBackground()
        }
        .navigationTitle("母舰")
        .navigationBarTitleDisplayMode(.large)
        .toolbarBackground(SilifieldPalette.canvas, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .confirmationDialog(
            "退出本机演示账号？",
            isPresented: $confirmSignOut,
            titleVisibility: .visible
        ) {
            Button("退出", role: .destructive) {
                Haptics.success()
                app.signOut()
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("退出后需要重新进入场域。这是本机演示账号，不涉及云端数据。")
        }
    }

    private var accountCard: some View {
        InsetCard {
            HStack(spacing: 14) {
                ZStack {
                    Circle()
                        .fill(
                            LinearGradient(
                                colors: [Color(hex: 0x30523D), Color(hex: 0x14291F)],
                                startPoint: .topLeading,
                                endPoint: .bottomTrailing
                            )
                        )
                    BrandMark(tone: .gold, height: 27)
                }
                .frame(width: 58, height: 58)
                .overlay {
                    Circle().strokeBorder(Color.white.opacity(0.18), lineWidth: 1)
                }

                VStack(alignment: .leading, spacing: 4) {
                    Text(app.account?.displayName ?? "本机演示账号")
                        .font(SilifieldTypography.title(17))
                        .foregroundStyle(SilifieldPalette.ink)
                    Text(app.account?.id ?? "demo:local")
                        .font(SilifieldTypography.mono(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                }

                Spacer(minLength: 4)

                Text("个人测试")
                    .font(SilifieldTypography.caption(11, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.clay)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(
                        Capsule(style: .continuous)
                            .fill(SilifieldPalette.goldLight.opacity(0.42))
                    )
            }
        }
        .accessibilityIdentifier("mothership.account")
    }

    private var petsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                SectionLabel(title: "猫咪伙伴", systemImage: "cat.fill")
                Spacer()
                Text("0")
                    .font(SilifieldTypography.caption(12, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.inkMuted)
            }

            InsetCard {
                VStack(alignment: .leading, spacing: 10) {
                    Image(systemName: "cat")
                        .font(.system(size: 28, weight: .medium))
                        .foregroundStyle(SilifieldPalette.gold)
                    Text("星球上还没有猫咪")
                        .font(SilifieldTypography.body(15, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.ink)
                    Text("接下来可以在原生毛色工坊里捏出第一只猫，它会从母舰出发，住进你的星球。")
                        .font(SilifieldTypography.body(13))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .lineSpacing(3)
                }
            }
            .accessibilityIdentifier("mothership.pets.empty")
        }
    }

    private var devicesSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                SectionLabel(title: "设备", systemImage: "sensor.fill")
                Spacer()
                Text("0")
                    .font(SilifieldTypography.caption(12, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.inkMuted)
            }

            InsetCard {
                VStack(alignment: .leading, spacing: 10) {
                    Image(systemName: "drop")
                        .font(.system(size: 28, weight: .medium))
                        .foregroundStyle(SilifieldPalette.moss)
                    Text("还没有连接设备")
                        .font(SilifieldTypography.body(15, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.ink)
                    Text("原生扫码与 BLE 配网接入后，饮水舱会从扫码开始进入这台设备，并支持同一 Wi-Fi 下的状态查看与控制。")
                        .font(SilifieldTypography.body(13))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .lineSpacing(3)
                }
            }
            .accessibilityIdentifier("mothership.devices.empty")
        }
    }

    private var aboutSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(title: "关于", systemImage: "sparkles")

            InsetCard {
                VStack(spacing: 0) {
                    InfoRow(systemImage: "shippingbox", title: "版本", value: appVersion)
                    Divider().overlay(SilifieldPalette.hairline)
                    InfoRow(systemImage: "cpu", title: "技术", value: "SwiftUI · Metal")
                    Divider().overlay(SilifieldPalette.hairline)
                    InfoRow(systemImage: "lock.shield", title: "数据", value: "仅本机")
                }
            }
        }
    }

    private var signOutButton: some View {
        Button {
            confirmSignOut = true
        } label: {
            Text("退出演示账号")
                .font(SilifieldTypography.body(14, weight: .semibold))
                .foregroundStyle(Color(hex: 0xA33A2E))
                .frame(maxWidth: .infinity, minHeight: 48)
                .background {
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .fill(Color.white.opacity(0.42))
                        .overlay {
                            RoundedRectangle(cornerRadius: 16, style: .continuous)
                                .strokeBorder(Color.white.opacity(0.55), lineWidth: 1)
                        }
                }
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("mothership.signOut")
    }

    private var appVersion: String {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "—"
        let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "—"
        return "\(version) (\(build))"
    }
}

private struct InfoRow: View {
    let systemImage: String
    let title: String
    let value: String

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: systemImage)
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(SilifieldPalette.gold)
                .frame(width: 20)
            Text(title)
                .font(SilifieldTypography.body(14, weight: .medium))
                .foregroundStyle(SilifieldPalette.ink)
            Spacer(minLength: 8)
            Text(value)
                .font(SilifieldTypography.body(13))
                .foregroundStyle(SilifieldPalette.inkMuted)
        }
        .padding(.vertical, 12)
    }
}
