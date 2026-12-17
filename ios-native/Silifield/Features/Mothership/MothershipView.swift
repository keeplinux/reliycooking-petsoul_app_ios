import SwiftUI
import SilifieldCore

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
                Text("\(app.cats.count)")
                    .font(SilifieldTypography.caption(12, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .accessibilityIdentifier("mothership.pets.count")
                Button {
                    Haptics.selection()
                    app.showCatStudio()
                } label: {
                    Image(systemName: "plus")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(SilifieldPalette.ink)
                        .frame(width: 30, height: 30)
                        .background(
                            Circle()
                                .fill(Color.white.opacity(0.55))
                                .overlay {
                                    Circle()
                                        .strokeBorder(SilifieldPalette.hairline, lineWidth: 1)
                                }
                        )
                }
                .buttonStyle(.plain)
                .accessibilityLabel("迎接新伙伴")
                .accessibilityIdentifier("mothership.pets.add")
            }

            if app.cats.isEmpty {
                InsetCard {
                    VStack(alignment: .leading, spacing: 12) {
                        Image(systemName: "cat")
                            .font(.system(size: 28, weight: .medium))
                            .foregroundStyle(SilifieldPalette.gold)
                        Text("还没有猫咪伙伴")
                            .font(SilifieldTypography.body(15, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.ink)
                        Text("给新伙伴取个名字，挑一款毛色。它会保存在这台手机的猫咪档案里。")
                            .font(SilifieldTypography.body(13))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                            .lineSpacing(3)
                        Button {
                            Haptics.selection()
                            app.showCatStudio()
                        } label: {
                            Label("迎接第一只猫", systemImage: "plus")
                        }
                        .buttonStyle(SecondaryButtonStyle())
                        .accessibilityIdentifier("mothership.pets.emptyAdd")
                    }
                }
            } else {
                VStack(spacing: 10) {
                    ForEach(app.cats) { profile in
                        CatCompanionCard(profile: profile) {
                            app.showCatStudio(profile.id)
                        }
                    }
                    Button {
                        Haptics.selection()
                        app.showCatStudio()
                    } label: {
                        Label("迎接新伙伴", systemImage: "plus")
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .accessibilityIdentifier("mothership.pets.addBottom")
                }
            }
        }
    }

    private var devicesSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                SectionLabel(title: "设备", systemImage: "sensor.fill")
                Spacer()
                Text("\(app.devices.count)")
                    .font(SilifieldTypography.caption(12, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                Button {
                    Haptics.selection()
                    app.showScan()
                } label: {
                    Image(systemName: "plus")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(SilifieldPalette.ink)
                        .frame(width: 30, height: 30)
                        .background(
                            Circle()
                                .fill(Color.white.opacity(0.55))
                                .overlay {
                                    Circle()
                                        .strokeBorder(SilifieldPalette.hairline, lineWidth: 1)
                                }
                        )
                }
                .buttonStyle(.plain)
                .accessibilityLabel("添加设备")
                .accessibilityIdentifier("mothership.addDevice")
            }

            if app.devices.isEmpty {
                InsetCard {
                    VStack(alignment: .leading, spacing: 10) {
                        Image(systemName: "drop")
                            .font(.system(size: 28, weight: .medium))
                            .foregroundStyle(SilifieldPalette.moss)
                        Text("还没有连接设备")
                            .font(SilifieldTypography.body(15, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.ink)
                        Text("从首页扫描饮水舱机身二维码，连接并完成 WiFi 配网后，它会出现在这里。")
                            .font(SilifieldTypography.body(13))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                            .lineSpacing(3)
                    }
                }
                .accessibilityIdentifier("mothership.devices.empty")
            } else {
                VStack(spacing: 12) {
                    ForEach(app.devices) { record in
                        DeviceCard(
                            record: record,
                            onOpen: {
                                Haptics.selection()
                                app.path.append(.deviceControl(record.sn))
                            },
                            onRemove: {
                                app.removeDevice(sn: record.sn)
                            }
                        )
                    }
                }
            }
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

private struct CatCompanionCard: View {
    let profile: CatProfile
    let onOpen: () -> Void

    var body: some View {
        Button(action: onOpen) {
            InsetCard {
                HStack(spacing: 12) {
                    CatAvatarTile(coat: profile.coat, size: 56)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(profile.name)
                            .font(SilifieldTypography.title(17))
                            .foregroundStyle(SilifieldPalette.ink)
                            .lineLimit(1)
                        Text("\(profile.coat.displayName) · \(profile.gender.displayName)")
                            .font(SilifieldTypography.caption(11, weight: .medium))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(profile.name)，\(profile.coat.displayName)，\(profile.gender.displayName)")
        .accessibilityIdentifier("mothership.cat.\(profile.id)")
    }
}

private struct DeviceCard: View {
    let record: DeviceRecord
    let onOpen: () -> Void
    let onRemove: () -> Void
    @State private var confirmRemove = false

    var body: some View {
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
                        Image(systemName: record.product?.symbolName ?? "shippingbox")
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
                            .accessibilityIdentifier("mothership.device.\(record.sn)")
                    }

                    Spacer(minLength: 4)
                    Text("已配网")
                        .font(SilifieldTypography.caption(11, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.moss)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(
                            Capsule(style: .continuous)
                                .fill(SilifieldPalette.moss.opacity(0.10))
                        )
                }

                HStack(spacing: 10) {
                    DeviceInfoPill(
                        systemImage: "wifi",
                        text: record.wifiSsid
                    )
                    DeviceInfoPill(
                        systemImage: "network",
                        text: record.ip
                    )
                }

                Button(action: onOpen) {
                    HStack(spacing: 8) {
                        Image(systemName: "wifi")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.moss)
                        Text("局域网控制")
                            .font(SilifieldTypography.body(14, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.ink)
                        Spacer(minLength: 4)
                        Text("查看状态与操作")
                            .font(SilifieldTypography.caption(11))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                        Image(systemName: "chevron.right")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }
                    .padding(.horizontal, 12)
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .background {
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .fill(SilifieldPalette.moss.opacity(0.07))
                            .overlay {
                                RoundedRectangle(cornerRadius: 14, style: .continuous)
                                    .strokeBorder(SilifieldPalette.moss.opacity(0.14), lineWidth: 1)
                            }
                    }
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("mothership.device.open.\(record.sn)")

                HStack(alignment: .center) {
                    Text("最近配网 \(Self.timeText(record.boundAt))")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                    Spacer()
                    Button("移除") {
                        confirmRemove = true
                    }
                    .font(SilifieldTypography.caption(12, weight: .semibold))
                    .foregroundStyle(Color(hex: 0xA33A2E))
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("mothership.device.remove.\(record.sn)")
                }
            }
        }
        .confirmationDialog(
            "移除这台设备？",
            isPresented: $confirmRemove,
            titleVisibility: .visible
        ) {
            Button("移除", role: .destructive) {
                Haptics.success()
                onRemove()
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("会移除这台手机上的设备记录和局域网控制凭据，不会重置饮水舱。重新扫码配网后可以再次加入。")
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

private struct DeviceInfoPill: View {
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
        .background(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(Color.white.opacity(0.45))
        )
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
