import SwiftUI

enum SilifieldPalette {
    static let canvas = Color(hex: 0xFAF7F0)
    static let paper = Color(hex: 0xFFFDF8)
    static let ink = Color(hex: 0x2A1B11)
    static let inkMuted = Color(hex: 0x756254)
    static let gold = Color(hex: 0xC79B52)
    static let goldLight = Color(hex: 0xE8D1A0)
    static let moss = Color(hex: 0x43613E)
    static let deepGreen = Color(hex: 0x1B3B2B)
    static let clay = Color(hex: 0x8B5D3C)
    static let rose = Color(hex: 0xD5939F)
    static let hairline = Color(hex: 0x2A1B11).opacity(0.08)
    static let scrim = Color(hex: 0x0B1711)
}

enum SilifieldTypography {
    static func display(_ size: CGFloat) -> Font {
        .custom("Huiwen-mincho", size: size)
    }

    static func title(_ size: CGFloat = 22) -> Font {
        .system(size: size, weight: .semibold, design: .rounded)
    }

    static func body(_ size: CGFloat = 15, weight: Font.Weight = .regular) -> Font {
        .system(size: size, weight: weight, design: .rounded)
    }

    static func caption(_ size: CGFloat = 12, weight: Font.Weight = .medium) -> Font {
        .system(size: size, weight: weight, design: .rounded)
    }

    static func mono(_ size: CGFloat = 11) -> Font {
        .system(size: size, weight: .medium, design: .monospaced)
    }
}

struct SilifieldBackground: View {
    var body: some View {
        ZStack {
            LinearGradient(
                colors: [
                    Color(hex: 0xFFFCF5),
                    SilifieldPalette.canvas,
                    Color(hex: 0xF0E7D9),
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )

            GeometryReader { proxy in
                Circle()
                    .fill(
                        RadialGradient(
                            colors: [SilifieldPalette.goldLight.opacity(0.42), .clear],
                            center: .center,
                            startRadius: 0,
                            endRadius: 330
                        )
                    )
                    .frame(width: 660, height: 660)
                    .position(x: proxy.size.width * 1.08, y: -40)
                    .blur(radius: 10)

                Circle()
                    .fill(
                        RadialGradient(
                            colors: [SilifieldPalette.moss.opacity(0.20), .clear],
                            center: .center,
                            startRadius: 0,
                            endRadius: 290
                        )
                    )
                    .frame(width: 580, height: 580)
                    .position(x: -80, y: proxy.size.height + 120)
                    .blur(radius: 18)
            }
        }
        .ignoresSafeArea()
    }
}

struct BrandMark: View {
    enum Tone {
        case ink
        case gold
    }

    let tone: Tone
    let height: CGFloat

    init(tone: Tone = .ink, height: CGFloat = 36) {
        self.tone = tone
        self.height = height
    }

    var body: some View {
        Image(tone == .ink ? "BrandInk" : "BrandGold")
            .resizable()
            .interpolation(.high)
            .scaledToFit()
            .frame(height: height)
            .accessibilityLabel("硅宠场域")
    }
}

struct SectionLabel: View {
    let title: String
    let systemImage: String

    var body: some View {
        Label {
            Text(title)
                .font(SilifieldTypography.title(18))
                .foregroundStyle(SilifieldPalette.ink)
        } icon: {
            Image(systemName: systemImage)
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(SilifieldPalette.gold)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

struct InsetCard<Content: View>: View {
    let content: Content

    init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    var body: some View {
        content
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background {
                RoundedRectangle(cornerRadius: 24, style: .continuous)
                    .fill(SilifieldPalette.paper.opacity(0.80))
                    .overlay {
                        RoundedRectangle(cornerRadius: 24, style: .continuous)
                            .strokeBorder(Color.white.opacity(0.72), lineWidth: 1)
                    }
                    .shadow(color: SilifieldPalette.ink.opacity(0.06), radius: 22, x: 0, y: 12)
            }
    }
}

struct PrimaryButtonStyle: ButtonStyle {
    var verticalPadding: CGFloat = 16
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(SilifieldTypography.body(16, weight: .semibold))
            .foregroundStyle(SilifieldPalette.paper)
            .frame(maxWidth: .infinity, minHeight: 54)
            .padding(.horizontal, 20)
            .background {
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: [
                                Color(hex: 0x493526),
                                Color(hex: 0x24170F),
                            ],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )
                    .overlay {
                        RoundedRectangle(cornerRadius: 18, style: .continuous)
                            .strokeBorder(Color.white.opacity(0.10), lineWidth: 1)
                    }
                    .shadow(color: SilifieldPalette.ink.opacity(0.20), radius: 18, x: 0, y: 10)
            }
            .padding(.vertical, verticalPadding)
            .scaleEffect(isEnabled && configuration.isPressed ? 0.985 : 1)
            .opacity(isEnabled ? (configuration.isPressed ? 0.92 : 1) : 0.45)
            .animation(.easeOut(duration: 0.16), value: configuration.isPressed)
    }
}

struct SecondaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(SilifieldTypography.body(14, weight: .semibold))
            .foregroundStyle(SilifieldPalette.ink)
            .frame(maxWidth: .infinity, minHeight: 48)
            .padding(.horizontal, 18)
            .background {
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(Color.white.opacity(configuration.isPressed ? 0.5 : 0.62))
                    .overlay {
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .strokeBorder(SilifieldPalette.hairline, lineWidth: 1)
                    }
            }
            .scaleEffect(isEnabled && configuration.isPressed ? 0.985 : 1)
            .opacity(isEnabled ? 1 : 0.45)
            .animation(.easeOut(duration: 0.16), value: configuration.isPressed)
    }
}

struct SoftGlassButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(SilifieldTypography.body(14, weight: .semibold))
            .foregroundStyle(.white)
            .frame(minHeight: 42)
            .padding(.horizontal, 14)
            .background {
                Capsule(style: .continuous)
                    .fill(Color.white.opacity(configuration.isPressed ? 0.18 : 0.10))
                    .overlay {
                        Capsule(style: .continuous)
                            .strokeBorder(Color.white.opacity(0.22), lineWidth: 1)
                    }
            }
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.14), value: configuration.isPressed)
    }
}
