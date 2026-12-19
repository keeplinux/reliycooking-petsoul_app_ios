import SilifieldCore
import SwiftUI
import UIKit

struct CatCoatPalette {
    let base: Color
    let shade: Color
    let light: Color
    let eye: Color
    let nose: Color
    let ear: Color
    let whisker: Color
    let tile: [Color]
}

extension CatCoat {
    var palette: CatCoatPalette {
        switch self {
        case .milk:
            CatCoatPalette(
                base: Color(hex: 0xF0E4D2),
                shade: Color(hex: 0xC9AE8B),
                light: Color(hex: 0xFFFBF2),
                eye: Color(hex: 0xB98A43),
                nose: Color(hex: 0xDDA6A5),
                ear: Color(hex: 0xE9B0AF),
                whisker: Color(hex: 0xA88E74),
                tile: [Color(hex: 0xFBF4E7), Color(hex: 0xEEDFC8)]
            )
        case .blueWhite:
            CatCoatPalette(
                base: Color(hex: 0x8496AD),
                shade: Color(hex: 0x5E6F84),
                light: Color(hex: 0xFBF9F3),
                eye: Color(hex: 0xD4A04D),
                nose: Color(hex: 0xD69DA3),
                ear: Color(hex: 0xE3ACB0),
                whisker: Color(hex: 0x516172),
                tile: [Color(hex: 0xEAF0F5), Color(hex: 0xD8E3EB)]
            )
        case .tuxedo:
            CatCoatPalette(
                base: Color(hex: 0x323136),
                shade: Color(hex: 0x17161A),
                light: Color(hex: 0xFCF7EA),
                eye: Color(hex: 0xE0B04A),
                nose: Color(hex: 0xCF969F),
                ear: Color(hex: 0xD48E96),
                whisker: Color(hex: 0xD9D0C1),
                tile: [Color(hex: 0xECEAE6), Color(hex: 0xDAD5CE)]
            )
        case .calico:
            CatCoatPalette(
                base: Color(hex: 0xF2E5D2),
                shade: Color(hex: 0x746055),
                light: Color(hex: 0xFFFBF3),
                eye: Color(hex: 0x86A455),
                nose: Color(hex: 0xD7A09B),
                ear: Color(hex: 0xE8AEAA),
                whisker: Color(hex: 0x9C8371),
                tile: [Color(hex: 0xF8EDE0), Color(hex: 0xE9D8C5)]
            )
        case .orange:
            CatCoatPalette(
                base: Color(hex: 0xD7A066),
                shade: Color(hex: 0xA66C36),
                light: Color(hex: 0xFFF2DE),
                eye: Color(hex: 0xA86D2E),
                nose: Color(hex: 0xDC9C95),
                ear: Color(hex: 0xE5A79F),
                whisker: Color(hex: 0x8A5D36),
                tile: [Color(hex: 0xFAECD8), Color(hex: 0xEFD5B2)]
            )
        case .charcoal:
            CatCoatPalette(
                base: Color(hex: 0x55565F),
                shade: Color(hex: 0x34353C),
                light: Color(hex: 0xD4D5DC),
                eye: Color(hex: 0xD8AD56),
                nose: Color(hex: 0xA98A91),
                ear: Color(hex: 0xBF9EA5),
                whisker: Color(hex: 0xCFCFD8),
                tile: [Color(hex: 0xEAEBEE), Color(hex: 0xD7D9DF)]
            )
        }
    }
}

struct CatBreedItem: Identifiable, Hashable {
    var id: String { name }
    let index: Int
    let name: String
    let assetName: String
    let nativeCoat: CatCoat
}

enum CatBreedCatalog {
    static let all: [CatBreedItem] = [
        CatBreedItem(index: 0, name: "英短蓝白", assetName: "CatBreed0", nativeCoat: .blueWhite),
        CatBreedItem(index: 1, name: "暹罗猫", assetName: "CatBreed1", nativeCoat: .charcoal),
        CatBreedItem(index: 2, name: "橘猫", assetName: "CatBreed2", nativeCoat: .orange),
        CatBreedItem(index: 3, name: "布偶猫", assetName: "CatBreed3", nativeCoat: .milk),
        CatBreedItem(index: 4, name: "美短银虎斑", assetName: "CatBreed4", nativeCoat: .blueWhite),
        CatBreedItem(index: 5, name: "三花猫", assetName: "CatBreed5", nativeCoat: .calico),
        CatBreedItem(index: 6, name: "纯白猫", assetName: "CatBreed6", nativeCoat: .milk),
        CatBreedItem(index: 7, name: "黑猫", assetName: "CatBreed7", nativeCoat: .tuxedo),
        CatBreedItem(index: 8, name: "缅因猫", assetName: "CatBreed8", nativeCoat: .orange),
        CatBreedItem(index: 9, name: "波斯猫", assetName: "CatBreed9", nativeCoat: .milk),
        CatBreedItem(index: 10, name: "异国短毛猫", assetName: "CatBreed10", nativeCoat: .orange),
        CatBreedItem(index: 11, name: "德文卷毛猫", assetName: "CatBreed11", nativeCoat: .blueWhite),
        CatBreedItem(index: 12, name: "阿比西尼亚猫", assetName: "CatBreed12", nativeCoat: .orange),
    ]

    static func assetName(forBreed breedName: String?, fallbackCoat coat: CatCoat) -> String {
        if let breedName,
           let match = all.first(where: { $0.name == breedName })
        {
            return match.assetName
        }
        switch coat {
        case .blueWhite: return "CatBreed0"
        case .charcoal: return "CatBreed1"
        case .orange: return "CatBreed2"
        case .calico: return "CatBreed5"
        case .milk: return "CatBreed6"
        case .tuxedo: return "CatBreed7"
        }
    }

    static func defaultBreedName(for coat: CatCoat) -> String {
        switch coat {
        case .blueWhite: return "英短蓝白"
        case .charcoal: return "暹罗猫"
        case .orange: return "橘猫"
        case .calico: return "三花猫"
        case .milk: return "纯白猫"
        case .tuxedo: return "黑猫"
        }
    }
}

/// Real 3D cat portrait tile: prefers the live 3D snapshot captured from the
/// 3D Cat Studio on save, falling back to the corresponding Blender 3D breed render.
struct CatAvatarTile: View {
    let breedName: String?
    let coat: CatCoat
    let avatarData: Data?
    var size: CGFloat = 64
    var frameless: Bool = false

    init(coat: CatCoat, size: CGFloat = 64, frameless: Bool = false) {
        self.breedName = nil
        self.coat = coat
        self.avatarData = nil
        self.size = size
        self.frameless = frameless
    }

    init(breedName: String?, coat: CatCoat, avatarData: Data? = nil, size: CGFloat = 64, frameless: Bool = false) {
        self.breedName = breedName
        self.coat = coat
        self.avatarData = avatarData
        self.size = size
        self.frameless = frameless
    }

    init(profile: CatProfile, size: CGFloat = 64, frameless: Bool = false) {
        self.breedName = profile.breedName
        self.coat = profile.coat
        self.avatarData = profile.avatarPNGData
        self.size = size
        self.frameless = frameless
    }

    var body: some View {
        let radius = size * 0.24
        ZStack {
            if !frameless {
                RoundedRectangle(cornerRadius: radius, style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: [Color(hex: 0xF5EFE3), Color(hex: 0xEAE1D1)],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )
            }

            if let avatarData, let uiImage = UIImage(data: avatarData) {
                Image(uiImage: uiImage)
                    .resizable()
                    .interpolation(.high)
                    .scaledToFill()
                    .frame(width: size, height: size)
                    .clipShape(Circle())
            } else {
                Image(CatBreedCatalog.assetName(forBreed: breedName, fallbackCoat: coat))
                    .resizable()
                    .interpolation(.high)
                    .scaledToFit()
                    .padding(frameless ? 0 : size * 0.04)
            }
        }
        .frame(width: size, height: size)
        .overlay {
            if !frameless {
                RoundedRectangle(cornerRadius: radius, style: .continuous)
                    .strokeBorder(Color(hex: 0x4C3829).opacity(0.10), lineWidth: 1)
            }
        }
    }
}

/// A permanent NPC cat living on the 3D planet ("猫咪伙伴"), clearly
/// distinguished from user-adopted real cats ("真实猫").
struct PlanetNpcCompanion: Identifiable, Hashable, Sendable {
    let id: String
    let name: String
    let breedName: String
    let avatarBreedKey: String
    let coat: CatCoat
    let gender: CatGender
    let habitat: String
    let personality: String
    let bio: String

    var roleTitle: String { "猫咪伙伴" }
}

enum PlanetCompanionCatalog {
    static let roaming: [PlanetNpcCompanion] = [
        PlanetNpcCompanion(
            id: "npc-siamese",
            name: "可可",
            breedName: "暹罗猫",
            avatarBreedKey: "暹罗猫",
            coat: .charcoal,
            gender: .female,
            habitat: "爪爪溪与溪岸小径",
            personality: "好奇向导 · 爱看小鱼",
            bio: "硅宠星球的原住民向导，蓝眼睛总是亮晶晶的，最喜欢沿着爪爪溪边散步、观察溪水里游动的小鱼。"
        ),
        PlanetNpcCompanion(
            id: "npc-shorthair",
            name: "灰灰",
            breedName: "英短蓝白",
            avatarBreedKey: "英短蓝白",
            coat: .blueWhite,
            gender: .male,
            habitat: "阳光草原与软草坡",
            personality: "温和慢热 · 爱晒太阳",
            bio: "性格沉稳温柔的草地原住民，步伐不紧不慢，最喜欢在温暖的阳光草地上打盹和陪伴新来的伙伴。"
        ),
        PlanetNpcCompanion(
            id: "npc-cow",
            name: "奥利奥",
            breedName: "奶牛猫",
            avatarBreedKey: "黑猫",
            coat: .tuxedo,
            gender: .male,
            habitat: "北侧树林与河岸草坪",
            personality: "活力探险 · 爱追伙伴",
            bio: "黑白花纹的小探险家，精力充沛，经常在树林与草原之间穿梭，还会招呼身边的小伙伴一起玩耍。"
        ),
    ]

    static let welcomeTabby = PlanetNpcCompanion(
        id: "npc-tabby",
        name: "阿狸",
        breedName: "狸花猫",
        avatarBreedKey: "橘猫",
        coat: .orange,
        gender: .male,
        habitat: "饮水舱与草地驿站",
        personality: "热情迎宾 · 巡逻草地",
        bio: "在你迎接第一只真实猫之前，阿狸会先替你照看饮水舱与周边草地，随时欢迎你创造属于自己的真实猫咪。"
    )

    static func active(hasRealCats: Bool) -> [PlanetNpcCompanion] {
        hasRealCats ? roaming : [welcomeTabby] + roaming
    }

    static func companion(forID id: String) -> PlanetNpcCompanion? {
        if id == welcomeTabby.id { return welcomeTabby }
        return roaming.first { $0.id == id }
    }
}

struct CatRoleBadge: View {
    enum Role {
        case realCat
        case companionNPC
    }

    let role: Role
    var plain: Bool = false

    var body: some View {
        let isReal = role == .realCat
        if plain {
            Text(isReal ? "真实猫" : "猫咪伙伴")
                .font(SilifieldTypography.caption(10, weight: .semibold))
                .foregroundStyle(isReal ? Color(hex: 0x8A5628) : SilifieldPalette.moss)
        } else {
            Text(isReal ? "真实猫" : "猫咪伙伴")
                .font(SilifieldTypography.caption(10, weight: .semibold))
                .foregroundStyle(isReal ? Color(hex: 0x7A491E) : SilifieldPalette.moss)
                .padding(.horizontal, 7)
                .padding(.vertical, 3)
                .background(
                    Capsule(style: .continuous)
                        .fill(isReal ? SilifieldPalette.goldLight.opacity(0.62) : SilifieldPalette.moss.opacity(0.12))
                )
        }
    }
}

struct PlanetCompanionDetailSheet: View {
    @Environment(\.dismiss) private var dismiss
    let companion: PlanetNpcCompanion
    let onLocate: () -> Void
    let onAdoptRealCat: (() -> Void)?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    InsetCard {
                        VStack(spacing: 12) {
                            CatAvatarTile(
                                breedName: companion.avatarBreedKey,
                                coat: companion.coat,
                                size: 124
                            )
                            HStack(spacing: 8) {
                                Text(companion.name)
                                    .font(SilifieldTypography.title(22))
                                    .foregroundStyle(SilifieldPalette.ink)
                                CatRoleBadge(role: .companionNPC)
                            }
                            Text("星球原住民伙伴 · 区别于你主动加入的「真实猫」")
                                .font(SilifieldTypography.caption(12))
                                .foregroundStyle(SilifieldPalette.inkMuted)
                                .multilineTextAlignment(.center)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 4)
                    }

                    InsetCard {
                        VStack(alignment: .leading, spacing: 10) {
                            companionInfoRow(label: "品种", value: companion.breedName)
                            Divider().overlay(SilifieldPalette.hairline)
                            companionInfoRow(label: "性别", value: companion.gender.displayName)
                            Divider().overlay(SilifieldPalette.hairline)
                            companionInfoRow(label: "性格", value: companion.personality)
                            Divider().overlay(SilifieldPalette.hairline)
                            companionInfoRow(label: "常驻区域", value: companion.habitat)
                        }
                    }

                    InsetCard {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("伙伴档案")
                                .font(SilifieldTypography.title(15))
                                .foregroundStyle(SilifieldPalette.ink)
                            Text(companion.bio)
                                .font(SilifieldTypography.body(14))
                                .foregroundStyle(SilifieldPalette.inkMuted)
                                .lineSpacing(4)
                        }
                    }

                    Button {
                        Haptics.selection()
                        dismiss()
                        onLocate()
                    } label: {
                        Label("在星球找到\(companion.name)", systemImage: "mappin.and.ellipse")
                    }
                    .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                    .accessibilityIdentifier("npc.locate.\(companion.id)")

                    if let onAdoptRealCat {
                        Button {
                            Haptics.selection()
                            dismiss()
                            onAdoptRealCat()
                        } label: {
                            Label("迎接我的真实猫", systemImage: "plus")
                        }
                        .buttonStyle(SecondaryButtonStyle())
                    }
                }
                .padding(.horizontal, 20)
                .padding(.top, 12)
                .padding(.bottom, 28)
            }
            .background(SilifieldBackground())
            .navigationTitle(companion.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    Text("\(companion.name) · 猫咪伙伴")
                        .font(SilifieldTypography.title(16))
                        .foregroundStyle(SilifieldPalette.ink)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") {
                        dismiss()
                    }
                    .font(SilifieldTypography.body(14))
                    .foregroundStyle(SilifieldPalette.ink)
                }
            }
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
    }

    private func companionInfoRow(label: String, value: String) -> some View {
        HStack {
            Text(label)
                .font(SilifieldTypography.caption(13))
                .foregroundStyle(SilifieldPalette.inkMuted)
            Spacer()
            Text(value)
                .font(SilifieldTypography.body(14))
                .foregroundStyle(SilifieldPalette.ink)
        }
    }
}
