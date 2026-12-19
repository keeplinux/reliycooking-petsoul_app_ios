import SwiftUI
import SilifieldCore

struct MothershipView: View {
    @EnvironmentObject private var app: AppModel
    @State private var confirmSignOut = false
    @State private var selectedNpc: PlanetNpcCompanion?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                accountHeader
                    .padding(.top, 12)
                    .padding(.bottom, 22)

                paperRule

                workshopRow
                    .padding(.vertical, 18)

                paperRule

                petsSection
                    .padding(.vertical, 22)

                paperRule

                npcCompanionsSection
                    .padding(.vertical, 22)

                paperRule

                devicesSection
                    .padding(.vertical, 22)

                paperRule

                aboutSection
                    .padding(.vertical, 22)

                paperRule

                signOutButton
                    .padding(.top, 18)
                    .padding(.bottom, 40)
            }
            .padding(.horizontal, 24)
        }
        .background {
            SilifieldBackground()
        }
        .navigationTitle("母舰")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) {
                Text("母舰")
                    .font(SilifieldTypography.title(17))
                    .foregroundStyle(SilifieldPalette.ink)
            }
        }
        .toolbarBackground(SilifieldPalette.canvas, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .sheet(item: $selectedNpc) { npc in
            PlanetCompanionDetailSheet(
                companion: npc,
                onLocate: {
                    app.locateOnPlanet(kind: "pet", id: npc.id)
                },
                onAdoptRealCat: {
                    app.showCatStudio()
                }
            )
        }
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

    private var paperRule: some View {
        Rectangle()
            .fill(SilifieldPalette.hairline)
            .frame(height: 1)
    }

    private var subtleRule: some View {
        Rectangle()
            .fill(SilifieldPalette.hairline.opacity(0.65))
            .frame(height: 0.5)
    }

    private var accountHeader: some View {
        HStack(alignment: .center, spacing: 14) {
            BrandMark(tone: .gold, height: 34)
                .frame(width: 44, height: 44)

            VStack(alignment: .leading, spacing: 3) {
                Text(app.account?.displayName ?? "本机演示账号")
                    .font(SilifieldTypography.title(21))
                    .foregroundStyle(SilifieldPalette.ink)
                Text("\(app.account?.id ?? "demo:local") · 个人测试")
                    .font(SilifieldTypography.mono(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
            }

            Spacer(minLength: 4)
        }
        .accessibilityIdentifier("mothership.account")
    }

    private var workshopRow: some View {
        Button {
            Haptics.selection()
            app.showCatStudio(app.cats.first?.id)
        } label: {
            HStack(alignment: .center, spacing: 12) {
                Image(systemName: "paintbrush.pointed")
                    .font(.system(size: 18, weight: .regular))
                    .foregroundStyle(SilifieldPalette.clay)
                    .frame(width: 24)

                VStack(alignment: .leading, spacing: 3) {
                    Text("3D 毛色工坊")
                        .font(SilifieldTypography.title(17))
                        .foregroundStyle(SilifieldPalette.ink)
                    Text("13 个猫咪品种 · 捏脸 · 手绘毛色 · 局部修毛")
                        .font(SilifieldTypography.caption(12, weight: .regular))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                }

                Spacer(minLength: 4)

                Image(systemName: "chevron.right")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(SilifieldPalette.inkMuted)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("mothership.workshop")
    }

    private var petsSection: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .firstTextBaseline) {
                Text("我的宠物")
                    .font(SilifieldTypography.title(18))
                    .foregroundStyle(SilifieldPalette.ink)
                Text("\(app.cats.count)")
                    .font(SilifieldTypography.mono(12))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .accessibilityIdentifier("mothership.pets.count")
                Spacer()
                Button {
                    Haptics.selection()
                    app.showCatStudio()
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "plus")
                            .font(.system(size: 12, weight: .semibold))
                        Text("新增")
                            .font(SilifieldTypography.caption(13, weight: .medium))
                    }
                    .foregroundStyle(SilifieldPalette.clay)
                    .padding(.vertical, 4)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("迎接新伙伴")
                .accessibilityIdentifier("mothership.pets.add")
            }

            if app.cats.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    Text("还没有录入宠物")
                        .font(SilifieldTypography.body(15, weight: .medium))
                        .foregroundStyle(SilifieldPalette.ink)
                    Text("主动加入你现实中的猫咪，定制专属品种、捏脸和毛色，它会作为真实猫住进星球。")
                        .font(SilifieldTypography.body(13))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .lineSpacing(4)
                    Button {
                        Haptics.selection()
                        app.showCatStudio()
                    } label: {
                        HStack(spacing: 5) {
                            Image(systemName: "plus")
                                .font(.system(size: 12, weight: .semibold))
                            Text("迎接第一只宠物")
                                .font(SilifieldTypography.body(14, weight: .semibold))
                        }
                        .foregroundStyle(SilifieldPalette.clay)
                        .padding(.top, 2)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("mothership.pets.emptyAdd")
                }
            } else {
                VStack(spacing: 0) {
                    ForEach(Array(app.cats.enumerated()), id: \.element.id) { index, profile in
                        if index > 0 {
                            subtleRule
                                .padding(.leading, 66)
                        }
                        PaperPetRow(
                            profile: profile,
                            onLocate: {
                                Haptics.selection()
                                app.locateOnPlanet(kind: "pet", id: profile.id)
                            },
                            onOpen: {
                                app.showCatStudio(profile.id)
                            },
                            onRemove: {
                                app.removeCat(id: profile.id)
                            }
                        )
                    }
                }
            }
        }
    }

    private var npcCompanionsSection: some View {
        let companions = PlanetCompanionCatalog.active(hasRealCats: !app.cats.isEmpty)
        return VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .firstTextBaseline) {
                Text("猫咪伙伴")
                    .font(SilifieldTypography.title(18))
                    .foregroundStyle(SilifieldPalette.ink)
                Spacer()
                Text("星球原住民 · \(companions.count)")
                    .font(SilifieldTypography.caption(12, weight: .regular))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .accessibilityIdentifier("mothership.npcs.count")
            }

            VStack(spacing: 0) {
                ForEach(Array(companions.enumerated()), id: \.element.id) { index, companion in
                    if index > 0 {
                        subtleRule
                            .padding(.leading, 66)
                    }
                    PaperNpcRow(
                        companion: companion,
                        onLocate: {
                            Haptics.selection()
                            app.locateOnPlanet(kind: "pet", id: companion.id)
                        },
                        onOpen: {
                            Haptics.selection()
                            selectedNpc = companion
                        }
                    )
                }
            }
        }
    }

    private var devicesSection: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .firstTextBaseline) {
                Text("设备")
                    .font(SilifieldTypography.title(18))
                    .foregroundStyle(SilifieldPalette.ink)
                Text("\(app.devices.count)")
                    .font(SilifieldTypography.mono(12))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                Spacer()
                Button {
                    Haptics.selection()
                    app.showScan()
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "plus")
                            .font(.system(size: 12, weight: .semibold))
                        Text("新增设备")
                            .font(SilifieldTypography.caption(13, weight: .medium))
                    }
                    .foregroundStyle(SilifieldPalette.moss)
                    .padding(.vertical, 4)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("添加设备")
                .accessibilityIdentifier("mothership.addDevice")
            }

            if app.devices.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    Text("还没有连接设备")
                        .font(SilifieldTypography.body(15, weight: .medium))
                        .foregroundStyle(SilifieldPalette.ink)
                    Text("在母舰点击新增设备，扫描饮水舱机身二维码并完成蓝牙配网后，它会出现在星球与这里。")
                        .font(SilifieldTypography.body(13))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .lineSpacing(4)
                    Button {
                        Haptics.selection()
                        app.showScan()
                    } label: {
                        HStack(spacing: 5) {
                            Image(systemName: "qrcode.viewfinder")
                                .font(.system(size: 13, weight: .medium))
                            Text("扫码新增设备")
                                .font(SilifieldTypography.body(14, weight: .semibold))
                        }
                        .foregroundStyle(SilifieldPalette.moss)
                        .padding(.top, 2)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("mothership.devices.emptyAdd")
                }
                .accessibilityIdentifier("mothership.devices.empty")
            } else {
                VStack(spacing: 0) {
                    ForEach(Array(app.devices.enumerated()), id: \.element.id) { index, record in
                        if index > 0 {
                            subtleRule
                                .padding(.vertical, 8)
                        }
                        PaperDeviceRow(
                            record: record,
                            onLocate: {
                                Haptics.selection()
                                app.locateOnPlanet(kind: "device", id: "dev-\(record.sn)")
                            },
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
            Text("关于")
                .font(SilifieldTypography.title(18))
                .foregroundStyle(SilifieldPalette.ink)

            VStack(spacing: 0) {
                PaperInfoRow(title: "版本", value: appVersion)
                subtleRule
                PaperInfoRow(title: "架构", value: "SwiftUI · Three.js")
                subtleRule
                PaperInfoRow(title: "存储", value: "本机优先 · 阿里云同步")
            }
        }
    }

    private var signOutButton: some View {
        Button {
            confirmSignOut = true
        } label: {
            Text("退出演示账号")
                .font(SilifieldTypography.body(14, weight: .medium))
                .foregroundStyle(Color(hex: 0xA33A2E))
                .frame(maxWidth: .infinity, minHeight: 44)
                .contentShape(Rectangle())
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

private struct PaperPetRow: View {
    let profile: CatProfile
    let onLocate: () -> Void
    let onOpen: () -> Void
    let onRemove: () -> Void
    @State private var confirmRemove = false

    var body: some View {
        HStack(spacing: 12) {
            Button(action: onOpen) {
                HStack(spacing: 14) {
                    CatAvatarTile(profile: profile, size: 54, frameless: true)
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(alignment: .firstTextBaseline, spacing: 7) {
                            Text(profile.name)
                                .font(SilifieldTypography.title(17))
                                .foregroundStyle(SilifieldPalette.ink)
                                .lineLimit(1)
                            CatRoleBadge(role: .realCat, plain: true)
                        }
                        Text("\(profile.breedName ?? CatBreedCatalog.defaultBreedName(for: profile.coat)) · \(profile.gender.displayName)")
                            .font(SilifieldTypography.caption(12, weight: .regular))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                    }
                    Spacer(minLength: 4)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("\(profile.name)，\(profile.breedName ?? profile.coat.displayName)，\(profile.gender.displayName)")
            .accessibilityIdentifier("mothership.cat.\(profile.id)")

            Button(action: onLocate) {
                HStack(spacing: 3) {
                    Image(systemName: "mappin.and.ellipse")
                        .font(.system(size: 12, weight: .medium))
                    Text("定位")
                        .font(SilifieldTypography.caption(12, weight: .medium))
                }
                .foregroundStyle(SilifieldPalette.clay)
                .padding(.vertical, 6)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("在星球找到\(profile.name)")

            Button {
                confirmRemove = true
            } label: {
                Image(systemName: "trash")
                    .font(.system(size: 13, weight: .regular))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .frame(width: 28, height: 28)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("移除\(profile.name)")
            .accessibilityIdentifier("mothership.cat.remove.\(profile.id)")
        }
        .padding(.vertical, 12)
        .confirmationDialog(
            "移除「\(profile.name)」？",
            isPresented: $confirmRemove,
            titleVisibility: .visible
        ) {
            Button("移除", role: .destructive) {
                Haptics.success()
                onRemove()
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("只会删除这台手机上的猫咪档案与捏脸记录，不能撤销。")
        }
    }
}

private struct PaperNpcRow: View {
    let companion: PlanetNpcCompanion
    let onLocate: () -> Void
    let onOpen: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Button(action: onOpen) {
                HStack(spacing: 14) {
                    CatAvatarTile(
                        breedName: companion.avatarBreedKey,
                        coat: companion.coat,
                        size: 54,
                        frameless: true
                    )
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(alignment: .firstTextBaseline, spacing: 7) {
                            Text(companion.name)
                                .font(SilifieldTypography.title(17))
                                .foregroundStyle(SilifieldPalette.ink)
                                .lineLimit(1)
                            CatRoleBadge(role: .companionNPC, plain: true)
                        }
                        Text("\(companion.breedName) · \(companion.gender.displayName) · \(companion.personality)")
                            .font(SilifieldTypography.caption(12, weight: .regular))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 4)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("\(companion.name)，猫咪伙伴，\(companion.breedName)，\(companion.gender.displayName)")
            .accessibilityIdentifier("mothership.npc.\(companion.id)")

            Button(action: onLocate) {
                HStack(spacing: 3) {
                    Image(systemName: "mappin.and.ellipse")
                        .font(.system(size: 12, weight: .medium))
                    Text("定位")
                        .font(SilifieldTypography.caption(12, weight: .medium))
                }
                .foregroundStyle(SilifieldPalette.moss)
                .padding(.vertical, 6)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("在星球找到\(companion.name)")
            .accessibilityIdentifier("mothership.npc.locate.\(companion.id)")
        }
        .padding(.vertical, 12)
    }
}

private struct PaperDeviceRow: View {
    let record: DeviceRecord
    let onLocate: () -> Void
    let onOpen: () -> Void
    let onRemove: () -> Void
    @State private var confirmRemove = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Button(action: onOpen) {
                HStack(alignment: .center, spacing: 12) {
                    Image(systemName: record.product?.symbolName ?? "drop")
                        .font(.system(size: 20, weight: .regular))
                        .foregroundStyle(SilifieldPalette.moss)
                        .frame(width: 28)

                    VStack(alignment: .leading, spacing: 3) {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text(record.displayName)
                                .font(SilifieldTypography.title(17))
                                .foregroundStyle(SilifieldPalette.ink)
                            Text("已配网")
                                .font(SilifieldTypography.caption(11, weight: .medium))
                                .foregroundStyle(SilifieldPalette.moss)
                        }
                        Text("SN \(record.sn) · \(record.wifiSsid) · \(record.ip)")
                            .font(SilifieldTypography.mono(11))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .accessibilityIdentifier("mothership.device.\(record.sn)")
                    }

                    Spacer(minLength: 4)

                    Image(systemName: "chevron.right")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("mothership.device.open.\(record.sn)")

            HStack(alignment: .center, spacing: 16) {
                Text("配网于 \(Self.timeText(record.boundAt))")
                    .font(SilifieldTypography.caption(11))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                Spacer()
                Button(action: onLocate) {
                    HStack(spacing: 3) {
                        Image(systemName: "mappin.and.ellipse")
                            .font(.system(size: 11, weight: .medium))
                        Text("星球定位")
                    }
                    .font(SilifieldTypography.caption(12, weight: .medium))
                    .foregroundStyle(SilifieldPalette.moss)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("在星球找到\(record.displayName)")

                Button("移除") {
                    confirmRemove = true
                }
                .font(SilifieldTypography.caption(12, weight: .medium))
                .foregroundStyle(Color(hex: 0xA33A2E))
                .buttonStyle(.plain)
                .accessibilityIdentifier("mothership.device.remove.\(record.sn)")
            }
            .padding(.leading, 40)
        }
        .padding(.vertical, 10)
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

private struct PaperInfoRow: View {
    let title: String
    let value: String

    var body: some View {
        HStack(spacing: 12) {
            Text(title)
                .font(SilifieldTypography.body(14, weight: .regular))
                .foregroundStyle(SilifieldPalette.inkMuted)
            Spacer(minLength: 8)
            Text(value)
                .font(SilifieldTypography.body(14, weight: .medium))
                .foregroundStyle(SilifieldPalette.ink)
        }
        .padding(.vertical, 11)
    }
}
