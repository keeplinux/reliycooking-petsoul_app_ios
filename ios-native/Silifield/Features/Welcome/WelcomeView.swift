import SwiftUI

struct WelcomeView: View {
    @EnvironmentObject private var app: AppModel
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var ringAngle = 0.0

    var body: some View {
        ZStack {
            SilifieldBackground()

            VStack(spacing: 0) {
                Spacer(minLength: 20)

                WelcomeOrb(ringAngle: ringAngle)
                    .frame(width: 310, height: 288)
                    .accessibilityHidden(true)

                VStack(spacing: 8) {
                    Text("硅宠场域")
                        .font(SilifieldTypography.display(40))
                        .tracking(3)
                        .foregroundStyle(SilifieldPalette.ink)

                    Text("SILIFIELD")
                        .font(.system(size: 10, weight: .semibold, design: .rounded))
                        .tracking(5.5)
                        .foregroundStyle(SilifieldPalette.inkMuted)
                }
                .padding(.top, 10)

                Text("把一颗会呼吸的猫咪星球\n装进口袋")
                    .font(SilifieldTypography.body(17))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .multilineTextAlignment(.center)
                    .lineSpacing(5)
                    .padding(.top, 22)

                Spacer(minLength: 26)

                VStack(spacing: 12) {
                    Button {
                        Haptics.lightImpact()
                        app.signInWithDemo()
                    } label: {
                        HStack(spacing: 10) {
                            Text("进入场域")
                            Image(systemName: "arrow.right")
                                .font(.system(size: 14, weight: .semibold))
                        }
                    }
                    .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
                    .accessibilityIdentifier("welcome.enter")

                    Text("个人测试版 · 数据只保存在这台设备")
                        .font(SilifieldTypography.caption(12))
                        .foregroundStyle(SilifieldPalette.inkMuted.opacity(0.86))
                        .accessibilityIdentifier("welcome.localOnly")
                }

                Text("上海硅宠场域科技有限公司")
                    .font(SilifieldTypography.caption(11, weight: .regular))
                    .foregroundStyle(SilifieldPalette.inkMuted.opacity(0.55))
                    .padding(.top, 24)
                    .padding(.bottom, 8)
            }
            .padding(.horizontal, 28)
        }
        .onAppear {
            guard !reduceMotion, ringAngle == 0 else { return }
            withAnimation(.linear(duration: 38).repeatForever(autoreverses: false)) {
                ringAngle = 360
            }
        }
    }
}

private struct WelcomeOrb: View {
    let ringAngle: Double

    var body: some View {
        ZStack {
            Circle()
                .fill(
                    RadialGradient(
                        colors: [SilifieldPalette.goldLight.opacity(0.55), .clear],
                        center: .center,
                        startRadius: 10,
                        endRadius: 170
                    )
                )
                .frame(width: 340, height: 340)
                .blur(radius: 10)

            Circle()
                .fill(
                    RadialGradient(
                        colors: [
                            Color(hex: 0xDDE8CA),
                            Color(hex: 0x8EAD82),
                            Color(hex: 0x31533D),
                            Color(hex: 0x152B20),
                        ],
                        center: UnitPoint(x: 0.31, y: 0.22),
                        startRadius: 4,
                        endRadius: 188
                    )
                )
                .frame(width: 224, height: 224)
                .overlay {
                    Circle()
                        .strokeBorder(Color.white.opacity(0.24), lineWidth: 1)
                }
                .overlay {
                    BrandMark(tone: .gold, height: 104)
                        .opacity(0.96)
                        .shadow(color: .black.opacity(0.16), radius: 8, x: 0, y: 5)
                }
                .shadow(color: SilifieldPalette.deepGreen.opacity(0.30), radius: 30, x: 0, y: 20)

            ZStack {
                Ellipse()
                    .stroke(
                        AngularGradient(
                            colors: [
                                SilifieldPalette.gold.opacity(0.06),
                                SilifieldPalette.gold.opacity(0.82),
                                SilifieldPalette.gold.opacity(0.10),
                                SilifieldPalette.gold.opacity(0.82),
                                SilifieldPalette.gold.opacity(0.06),
                            ],
                            center: .center
                        ),
                        lineWidth: 1.5
                    )

                Circle()
                    .fill(SilifieldPalette.goldLight)
                    .frame(width: 8, height: 8)
                    .shadow(color: SilifieldPalette.gold.opacity(0.8), radius: 7)
                    .offset(x: 156)
            }
            .frame(width: 300, height: 94)
            .rotationEffect(.degrees(-18))
            .rotationEffect(.degrees(ringAngle))

            Circle()
                .fill(Color.white.opacity(0.05))
                .frame(width: 5, height: 5)
                .offset(x: -118, y: -76)

            Circle()
                .fill(SilifieldPalette.goldLight.opacity(0.75))
                .frame(width: 4, height: 4)
                .offset(x: 112, y: 88)
        }
    }
}
